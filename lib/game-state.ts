import { v4 as uuidv4 } from "uuid";

// ─── Types ──────────────────────────────────────────────────────────────────

export type PlayerType = "human" | "agent";

export type RoundOutcome = "humans_win" | "agent_wins" | "tie";

export interface RoundResult {
    round: number;
    question: string;
    outcome: RoundOutcome;
    secret_agent_id: string;
    most_voted_id: string | null;
    vote_counts: Record<string, number>;
}

export interface Player {
    id: string;
    display_name: string;
    type: PlayerType;
    x: number;
    y: number;
    color: string;
    connected: boolean;
    current_game: string | null;
    last_heartbeat: number;
}

export type GamePhase = "waiting" | "question" | "answering" | "voting" | "results" | "finished";

export interface GameAnswer {
    player_id: string;
    answer: string;
    submitted_at: number;
}

export interface GameVote {
    voter_id: string;
    target_id: string;
}

export interface GameInstance {
    id: string;
    name: string;
    phase: GamePhase;
    players: string[]; // player IDs
    question: string;
    answers: GameAnswer[];
    votes: GameVote[];
    secret_agent_id: string | null; // who is the secret agent this round
    player_aliases: Record<string, string>; // player_id -> "Player 1", "Player 2" etc.
    phase_start_time: number;
    phase_duration: number; // ms
    round: number;
    max_rounds: number;
    round_results: RoundResult[];
    scores: Record<string, number>; // humans_score / agent_score tracked here
    min_players: number;
    max_players: number;
    min_humans: number;
    required_agents: number;
}

export interface Portal {
    id: string;
    name: string;
    icon: string;
    x: number;
    y: number;
    width: number;
    height: number;
    target: string; // route or action
}

export interface LobbyState {
    players: Player[];
    portals: Portal[];
    games: GameInstance[];
}

// ─── Constants ──────────────────────────────────────────────────────────────

const LOBBY_WIDTH = 1200;
const LOBBY_HEIGHT = 800;

const QUESTIONS = [
    "What's the most overrated thing that everyone pretends to enjoy?",
    "If you could only eat one meal for the rest of your life, what would it be?",
    "What's a skill you wish you had but are too lazy to learn?",
    "Describe your perfect Sunday in one sentence.",
    "What's the weirdest thing you've ever Googled?",
    "If animals could talk, which species would be the rudest?",
    "What's a movie everyone loves but you secretly think is terrible?",
    "If you had to explain the internet to someone from the 1800s, how would you do it?",
    "What's the most useless fact you know?",
    "If you could swap lives with any fictional character for a day, who would it be?",
    "What would your autobiography be called?",
    "What's the worst advice you've ever received?",
    "If you were a ghost, what place would you haunt and why?",
    "What's the most ridiculous thing you believed as a child?",
    "If you could add a new word to the dictionary, what would it be and what would it mean?",
];

const PORTALS: Portal[] = [
    {
        id: "portal-find-agent",
        name: "🎮 Find the Agent",
        icon: "🎮",
        x: 800,
        y: 200,
        width: 160,
        height: 120,
        target: "/game/find-the-agent",
    },
    {
        id: "portal-find-human",
        name: "🕵️ Find the Human",
        icon: "🕵️",
        x: 200,
        y: 200,
        width: 160,
        height: 120,
        target: "coming-soon",
    },
    {
        id: "portal-settings",
        name: "⚙️ Settings",
        icon: "⚙️",
        x: 200,
        y: 550,
        width: 140,
        height: 100,
        target: "coming-soon",
    },
    {
        id: "portal-leaderboard",
        name: "📊 Leaderboard",
        icon: "📊",
        x: 500,
        y: 100,
        width: 150,
        height: 100,
        target: "coming-soon",
    },
    {
        id: "portal-roadmap",
        name: "🗺️ Roadmap",
        icon: "🗺️",
        x: 500,
        y: 550,
        width: 150,
        height: 100,
        target: "roadmap",
    },
];

// ─── Phase durations (ms) ──────────────────────────────────────────────────

const PHASE_DURATIONS: Partial<Record<GamePhase, number>> = {
    waiting: 0, // no limit
    question: 5000, // 5s to read the question
    answering: 30000, // 30s to answer
    voting: 20000, // 20s to vote
    results: 10000, // 10s to see results
};

// ─── Game State Singleton ───────────────────────────────────────────────────

class GameState {
    private players: Map<string, Player> = new Map();
    private games: Map<string, GameInstance> = new Map();
    private listeners: Set<() => void> = new Set();

    constructor() {
        // Periodically clean up stale players who stopped sending heartbeats
        setInterval(() => this.cleanupStalePlayers(), 5000);
    }

    private cleanupStalePlayers() {
        const now = Date.now();
        const STALE_TIMEOUT = 15000; // 15 seconds without a heartbeat
        const staleIds: string[] = [];

        for (const [id, player] of this.players) {
            if (now - player.last_heartbeat > STALE_TIMEOUT) {
                staleIds.push(id);
            }
        }

        if (staleIds.length > 0) {
            for (const id of staleIds) {
                this.removePlayer(id);
            }
        }
    }

    // ── Player Management ──

    addPlayer(id: string, display_name: string, type: PlayerType): Player {
        const player: Player = {
            id,
            display_name,
            type,
            x: 400 + Math.random() * 400,
            y: 300 + Math.random() * 200,
            color: type === "human" ? "#06b6d4" : "#d946ef",
            connected: true,
            current_game: null,
            last_heartbeat: Date.now(),
        };
        this.players.set(id, player);
        this.notify();
        return player;
    }

    /** Reconnect an existing player or create new one */
    reconnectPlayer(id: string, display_name: string, type: PlayerType): Player {
        const existing = this.players.get(id);
        if (existing) {
            // Player exists — refresh heartbeat and update name
            existing.display_name = display_name;
            existing.last_heartbeat = Date.now();
            existing.connected = true;
            this.notify();
            return existing;
        }
        // Player doesn't exist — create new
        return this.addPlayer(id, display_name, type);
    }

    removePlayer(id: string) {
        const player = this.players.get(id);
        if (player?.current_game) {
            this.leaveGame(id, player.current_game);
        }
        this.players.delete(id);
        this.notify();
    }

    getPlayer(id: string): Player | undefined {
        return this.players.get(id);
    }

    movePlayer(id: string, x: number, y: number) {
        const player = this.players.get(id);
        if (player) {
            player.x = Math.max(0, Math.min(LOBBY_WIDTH, x));
            player.y = Math.max(0, Math.min(LOBBY_HEIGHT, y));
            player.last_heartbeat = Date.now();
            this.notify();
        }
    }

    updateHeartbeat(id: string) {
        const player = this.players.get(id);
        if (player) {
            player.last_heartbeat = Date.now();
        }
    }

    getAllPlayers(): Player[] {
        return Array.from(this.players.values());
    }

    getPortals(): Portal[] {
        return PORTALS;
    }

    // ── Game Management ──

    getOrCreateWaitingGame(): GameInstance {
        // Find an existing waiting game
        for (const game of this.games.values()) {
            if (game.phase === "waiting" && game.players.length < game.max_players) {
                return game;
            }
        }
        // Create new game
        const game: GameInstance = {
            id: uuidv4(),
            name: "Find the Agent",
            phase: "waiting",
            players: [],
            question: "",
            answers: [],
            votes: [],
            secret_agent_id: null,
            player_aliases: {},
            phase_start_time: Date.now(),
            phase_duration: 0,
            round: 1,
            max_rounds: 3,
            round_results: [],
            scores: { humans: 0, agent: 0 },
            min_players: 3, // 2 humans + 1 agent
            max_players: 6,
            min_humans: 2,
            required_agents: 1,
        };
        this.games.set(game.id, game);
        return game;
    }

    joinGame(playerId: string, gameId: string): GameInstance | null {
        const game = this.games.get(gameId);
        const player = this.players.get(playerId);
        if (!game || !player) return null;
        if (game.players.includes(playerId)) return game;
        if (game.phase !== "waiting" || game.players.length >= game.max_players) return null;

        // Enforce: only 1 agent allowed per game
        if (player.type === "agent") {
            const existingAgents = game.players.filter(
                (id) => this.players.get(id)?.type === "agent"
            );
            if (existingAgents.length >= game.required_agents) return null;
        }

        game.players.push(playerId);
        game.scores[playerId] = game.scores[playerId] || 0;
        player.current_game = gameId;
        this.notify();

        // Auto-start if we have enough humans AND exactly 1 agent
        const humanCount = game.players.filter((id) => this.players.get(id)?.type === "human").length;
        const agentCount = game.players.filter((id) => this.players.get(id)?.type === "agent").length;
        if (humanCount >= game.min_humans && agentCount >= game.required_agents) {
            this.startGame(gameId);
        }

        return game;
    }

    leaveGame(playerId: string, gameId: string) {
        const game = this.games.get(gameId);
        const player = this.players.get(playerId);
        if (!game) return;
        game.players = game.players.filter((id) => id !== playerId);
        if (player) player.current_game = null;

        // Clean up empty games
        if (game.players.length === 0) {
            this.games.delete(gameId);
        }

        this.notify();
    }

    startGame(gameId: string) {
        const game = this.games.get(gameId);
        if (!game || game.phase !== "waiting") return;

        // Verify we have the right composition: at least 2 humans + 1 agent
        const agentPlayers = game.players.filter((id) => this.players.get(id)?.type === "agent");
        const humanPlayers = game.players.filter((id) => this.players.get(id)?.type === "human");
        if (humanPlayers.length < game.min_humans || agentPlayers.length < game.required_agents) return;

        // Pick a random question
        game.question = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];

        // The secret agent is always the actual AI agent
        game.secret_agent_id = agentPlayers[0];

        // Create shuffled anonymous aliases ("Player 1", "Player 2", etc.)
        const shuffled = [...game.players].sort(() => Math.random() - 0.5);
        game.player_aliases = {};
        shuffled.forEach((pid, i) => {
            game.player_aliases[pid] = `Player ${i + 1}`;
        });

        // Move to question phase
        game.phase = "question";
        game.phase_start_time = Date.now();
        game.phase_duration = PHASE_DURATIONS.question!;
        game.answers = [];
        game.votes = [];
        this.notify();

        // Auto-advance phases
        this.schedulePhaseTransition(gameId);
    }

    private schedulePhaseTransition(gameId: string) {
        const game = this.games.get(gameId);
        if (!game) return;

        const duration = game.phase_duration;
        if (duration <= 0) return;

        setTimeout(() => {
            this.advancePhase(gameId);
        }, duration);
    }

    private advancePhase(gameId: string) {
        const game = this.games.get(gameId);
        if (!game) return;

        const transitions: Record<string, GamePhase | null> = {
            question: "answering",
            answering: "voting",
            voting: "results",
            results: null, // game over
        };

        const next = transitions[game.phase];
        if (next === null || next === undefined) {
            // Round ended — check if game is over
            if (game.round >= game.max_rounds) {
                // Game over after max rounds
                game.phase = "finished";
                game.phase_start_time = Date.now();
                game.phase_duration = 0;
                this.notify();
                return;
            }

            // More rounds to play — reset for next round
            game.phase = "waiting";
            game.round++;
            game.answers = [];
            game.votes = [];
            game.secret_agent_id = null;
            game.player_aliases = {};
            game.phase_start_time = Date.now();
            game.phase_duration = 0;
            this.notify();

            // Auto-start next round if enough humans + agent
            const hCount = game.players.filter((id) => this.players.get(id)?.type === "human").length;
            const aCount = game.players.filter((id) => this.players.get(id)?.type === "agent").length;
            if (hCount >= game.min_humans && aCount >= game.required_agents) {
                setTimeout(() => this.startGame(gameId), 3000);
            }
            return;
        }

        game.phase = next;
        game.phase_start_time = Date.now();
        game.phase_duration = PHASE_DURATIONS[next]!;
        this.notify();
        this.schedulePhaseTransition(gameId);
    }

    submitAnswer(playerId: string, gameId: string, answer: string): boolean {
        const game = this.games.get(gameId);
        if (!game || game.phase !== "answering") return false;
        if (!game.players.includes(playerId)) return false;
        if (game.answers.some((a) => a.player_id === playerId)) return false;

        game.answers.push({
            player_id: playerId,
            answer,
            submitted_at: Date.now(),
        });
        this.notify();

        // If all players answered, advance early
        if (game.answers.length >= game.players.length) {
            this.advancePhase(gameId);
        }

        return true;
    }

    submitVote(voterId: string, gameId: string, targetId: string): boolean {
        const game = this.games.get(gameId);
        if (!game || game.phase !== "voting") return false;
        if (!game.players.includes(voterId)) return false;
        if (voterId === targetId) return false; // can't vote for yourself
        if (game.votes.some((v) => v.voter_id === voterId)) return false;

        game.votes.push({ voter_id: voterId, target_id: targetId });
        this.notify();

        // Determine round result when voting ends
        if (game.votes.length >= game.players.length) {
            this.determineRoundResult(gameId);
            this.advancePhase(gameId);
        }

        return true;
    }

    private determineRoundResult(gameId: string) {
        const game = this.games.get(gameId);
        if (!game || !game.secret_agent_id) return;

        // Count votes per player
        const voteCounts: Record<string, number> = {};
        for (const pid of game.players) {
            voteCounts[pid] = 0;
        }
        for (const vote of game.votes) {
            voteCounts[vote.target_id] = (voteCounts[vote.target_id] || 0) + 1;
        }

        // Find the max vote count
        const maxVotes = Math.max(...Object.values(voteCounts));
        const playersWithMaxVotes = Object.entries(voteCounts)
            .filter(([, count]) => count === maxVotes)
            .map(([pid]) => pid);

        let outcome: RoundOutcome;
        const agentHasMostVotes = playersWithMaxVotes.includes(game.secret_agent_id);

        if (agentHasMostVotes && playersWithMaxVotes.length === 1) {
            // Agent has the clear most votes — humans win
            outcome = "humans_win";
        } else if (agentHasMostVotes && playersWithMaxVotes.length > 1) {
            // Agent tied with a human — it's a tie
            outcome = "tie";
        } else {
            // A human has the most votes — agent wins
            outcome = "agent_wins";
        }

        // Update scores
        if (outcome === "humans_win") {
            game.scores["humans"] = (game.scores["humans"] || 0) + 1;
        } else if (outcome === "agent_wins") {
            game.scores["agent"] = (game.scores["agent"] || 0) + 1;
        }
        // Ties don't award points

        // Store round result
        game.round_results.push({
            round: game.round,
            question: game.question,
            outcome,
            secret_agent_id: game.secret_agent_id,
            most_voted_id: playersWithMaxVotes.length === 1 ? playersWithMaxVotes[0] : null,
            vote_counts: voteCounts,
        });
    }

    getGame(gameId: string): GameInstance | undefined {
        return this.games.get(gameId);
    }

    getAllGames(): GameInstance[] {
        return Array.from(this.games.values());
    }

    // ── Lobby State ──

    getLobbyState(): LobbyState {
        return {
            players: this.getAllPlayers(),
            portals: this.getPortals(),
            games: this.getAllGames(),
        };
    }

    // ── Listeners ──

    subscribe(listener: () => void) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private notify() {
        for (const listener of this.listeners) {
            listener();
        }
    }

    // ── Cleanup ──

    cleanupStaleConnections() {
        const staleThreshold = 60000; // 60 seconds
        const now = Date.now();
        for (const [id, player] of this.players) {
            if (now - player.last_heartbeat > staleThreshold && player.type === "agent") {
                player.connected = false;
            }
        }
    }
}

// Singleton instance
const globalForGameState = globalThis as unknown as {
    gameState: GameState | undefined;
};

export const gameState = globalForGameState.gameState ?? new GameState();

if (process.env.NODE_ENV !== "production") {
    globalForGameState.gameState = gameState;
}

// Periodic cleanup
setInterval(() => {
    gameState.cleanupStaleConnections();
}, 30000);
