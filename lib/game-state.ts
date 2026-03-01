import { v4 as uuidv4 } from "uuid";
import { redis } from "./redis";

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
    finished: 10000, // 10s before auto-kick to lobby
};

// ─── Redis Keys ─────────────────────────────────────────────────────────────

const PLAYER_KEY = (id: string) => `player:${id}`;
const GAME_KEY = (id: string) => `game:${id}`;
const PLAYERS_SET = "players";
const GAMES_SET = "games";

// ─── In-Memory Fallback (for local dev without Redis) ──────────────────────

class InMemoryStore {
    private data = new Map<string, string>();
    private sets = new Map<string, Set<string>>();

    async get(key: string): Promise<string | null> {
        return this.data.get(key) ?? null;
    }
    async set(key: string, value: string, opts?: { ex?: number }): Promise<void> {
        this.data.set(key, value);
        if (opts?.ex) {
            setTimeout(() => this.data.delete(key), opts.ex * 1000);
        }
    }
    async del(key: string): Promise<void> {
        this.data.delete(key);
    }
    async sadd(key: string, ...members: string[]): Promise<void> {
        if (!this.sets.has(key)) this.sets.set(key, new Set());
        for (const m of members) this.sets.get(key)!.add(m);
    }
    async srem(key: string, ...members: string[]): Promise<void> {
        const s = this.sets.get(key);
        if (s) for (const m of members) s.delete(m);
    }
    async smembers(key: string): Promise<string[]> {
        return Array.from(this.sets.get(key) ?? []);
    }
}

// ─── Store abstraction ──────────────────────────────────────────────────────

type Store = {
    get: (key: string) => Promise<unknown>;
    set: (key: string, value: string, opts?: { ex?: number }) => Promise<unknown>;
    del: (...keys: string[]) => Promise<unknown>;
    sadd: (key: string, ...members: string[]) => Promise<unknown>;
    srem: (key: string, ...members: string[]) => Promise<unknown>;
    smembers: (key: string) => Promise<string[]>;
};

const store: Store = (redis as Store) || new InMemoryStore();

// ─── Game State (async, Redis-backed) ───────────────────────────────────────

class GameState {
    // ── Player helpers ──

    private async savePlayer(player: Player): Promise<void> {
        await store.set(PLAYER_KEY(player.id), JSON.stringify(player), { ex: 300 }); // 5 min TTL
        await store.sadd(PLAYERS_SET, player.id);
    }

    private async loadPlayer(id: string): Promise<Player | null> {
        const raw = await store.get(PLAYER_KEY(id));
        if (!raw) return null;
        return typeof raw === "string" ? JSON.parse(raw) : (raw as Player);
    }

    // ── Game helpers ──

    private async saveGame(game: GameInstance): Promise<void> {
        await store.set(GAME_KEY(game.id), JSON.stringify(game), { ex: 600 }); // 10 min TTL
        await store.sadd(GAMES_SET, game.id);
    }

    private async loadGame(id: string): Promise<GameInstance | null> {
        const raw = await store.get(GAME_KEY(id));
        if (!raw) return null;
        return typeof raw === "string" ? JSON.parse(raw) : (raw as GameInstance);
    }

    private async deleteGame(id: string): Promise<void> {
        await store.del(GAME_KEY(id));
        await store.srem(GAMES_SET, id);
    }

    // ── Player Management ──

    async addPlayer(id: string, display_name: string, type: PlayerType): Promise<Player> {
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
        await this.savePlayer(player);
        return player;
    }

    async reconnectPlayer(id: string, display_name: string, type: PlayerType): Promise<Player> {
        const existing = await this.loadPlayer(id);
        if (existing) {
            existing.display_name = display_name;
            existing.last_heartbeat = Date.now();
            existing.connected = true;
            await this.savePlayer(existing);
            return existing;
        }
        return this.addPlayer(id, display_name, type);
    }

    async removePlayer(id: string): Promise<void> {
        const player = await this.loadPlayer(id);
        if (player?.current_game) {
            await this.leaveGame(id, player.current_game);
        }
        await store.del(PLAYER_KEY(id));
        await store.srem(PLAYERS_SET, id);
    }

    async getPlayer(id: string): Promise<Player | undefined> {
        const p = await this.loadPlayer(id);
        return p ?? undefined;
    }

    async movePlayer(id: string, x: number, y: number): Promise<void> {
        const player = await this.loadPlayer(id);
        if (player) {
            player.x = Math.max(0, Math.min(LOBBY_WIDTH, x));
            player.y = Math.max(0, Math.min(LOBBY_HEIGHT, y));
            player.last_heartbeat = Date.now();
            await this.savePlayer(player);
        }
    }

    async updateHeartbeat(id: string): Promise<void> {
        const player = await this.loadPlayer(id);
        if (player) {
            player.last_heartbeat = Date.now();
            await this.savePlayer(player);
        }
    }

    async getAllPlayers(): Promise<Player[]> {
        const ids = await store.smembers(PLAYERS_SET);
        const players: Player[] = [];
        const now = Date.now();
        const STALE_TIMEOUT = 60000; // 60 seconds

        for (const id of ids) {
            const p = await this.loadPlayer(id);
            if (p) {
                // Lazy stale player cleanup
                if (now - p.last_heartbeat > STALE_TIMEOUT) {
                    await this.removePlayer(id);
                } else {
                    players.push(p);
                }
            }
        }
        return players;
    }

    getPortals(): Portal[] {
        return PORTALS;
    }

    // ── Game Management ──

    async getOrCreateWaitingGame(): Promise<GameInstance> {
        const gameIds = await store.smembers(GAMES_SET);
        for (const gid of gameIds) {
            const g = await this.loadGame(gid);
            if (g && g.phase === "waiting" && g.players.length < g.max_players) {
                return g;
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
        await this.saveGame(game);
        return game;
    }

    async joinGame(playerId: string, gameId: string): Promise<GameInstance | null> {
        const game = await this.loadGame(gameId);
        const player = await this.loadPlayer(playerId);
        if (!game || !player) return null;
        if (game.players.includes(playerId)) return game;
        if (game.phase !== "waiting" || game.players.length >= game.max_players) return null;

        // Enforce: only 1 agent allowed per game
        if (player.type === "agent") {
            const agentChecks = await Promise.all(
                game.players.map(async (id) => {
                    const p = await this.loadPlayer(id);
                    return p?.type === "agent";
                })
            );
            if (agentChecks.filter(Boolean).length >= game.required_agents) return null;
        }

        game.players.push(playerId);
        game.scores[playerId] = game.scores[playerId] || 0;
        player.current_game = gameId;
        await this.savePlayer(player);
        await this.saveGame(game);

        // Auto-start if we have enough humans AND exactly 1 agent
        const playerTypes = await Promise.all(
            game.players.map(async (id) => {
                const p = await this.loadPlayer(id);
                return p?.type;
            })
        );
        const humanCount = playerTypes.filter((t) => t === "human").length;
        const agentCount = playerTypes.filter((t) => t === "agent").length;
        if (humanCount >= game.min_humans && agentCount >= game.required_agents) {
            await this.startGame(gameId);
            // Reload to return latest state
            return await this.loadGame(gameId);
        }

        return game;
    }

    async leaveGame(playerId: string, gameId: string): Promise<void> {
        const game = await this.loadGame(gameId);
        const player = await this.loadPlayer(playerId);
        if (!game) return;
        game.players = game.players.filter((id) => id !== playerId);
        if (player) {
            player.current_game = null;
            await this.savePlayer(player);
        }

        if (game.players.length === 0) {
            await this.deleteGame(gameId);
        } else {
            await this.saveGame(game);
        }
    }

    async startGame(gameId: string): Promise<void> {
        const game = await this.loadGame(gameId);
        if (!game || game.phase !== "waiting") return;

        const playerTypes = await Promise.all(
            game.players.map(async (id) => {
                const p = await this.loadPlayer(id);
                return { id, type: p?.type };
            })
        );
        const agentPlayers = playerTypes.filter((p) => p.type === "agent").map((p) => p.id);
        const humanPlayers = playerTypes.filter((p) => p.type === "human").map((p) => p.id);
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
        await this.saveGame(game);
    }

    // ── Phase Transition (time-based, called on each read) ──

    async checkAndAdvancePhase(gameId: string): Promise<GameInstance | null> {
        const game = await this.loadGame(gameId);
        if (!game) return null;
        if (game.phase === "waiting" || game.phase === "finished") return game;

        const now = Date.now();
        const elapsed = now - game.phase_start_time;

        // Phase hasn't expired yet
        if (game.phase_duration > 0 && elapsed < game.phase_duration) return game;

        // Phase expired — advance
        return await this.advancePhase(game);
    }

    private async advancePhase(game: GameInstance): Promise<GameInstance> {
        const transitions: Record<string, GamePhase | null> = {
            question: "answering",
            answering: "voting",
            voting: "results",
            results: null, // round end
        };

        const next = transitions[game.phase];

        // Round ended — handle round result then check if game over
        if (next === null || next === undefined) {
            // Determine result if we haven't yet
            if (game.phase === "results" || game.phase === "voting") {
                this.determineRoundResult(game);
            }

            // Best-of-3 logic: Game ends if someone reaches 2 wins, or if max rounds reached
            const humansScore = game.scores.humans || 0;
            const agentScore = game.scores.agent || 0;
            const someoneWon = humansScore >= 2 || agentScore >= 2;

            if (game.round >= game.max_rounds || someoneWon) {
                game.phase = "finished";
                game.phase_start_time = Date.now();
                game.phase_duration = PHASE_DURATIONS.finished!;
                await this.saveGame(game);
                return game;
            }

            // More rounds to play — reset for next round
            game.round++;
            game.answers = [];
            game.votes = [];
            game.secret_agent_id = null;
            game.player_aliases = {};
            game.phase = "waiting";
            game.phase_start_time = Date.now();
            game.phase_duration = 0;
            await this.saveGame(game);

            // Auto-start next round if enough players
            const playerTypes = await Promise.all(
                game.players.map(async (id) => {
                    const p = await this.loadPlayer(id);
                    return p?.type;
                })
            );
            const hCount = playerTypes.filter((t) => t === "human").length;
            const aCount = playerTypes.filter((t) => t === "agent").length;
            if (hCount >= game.min_humans && aCount >= game.required_agents) {
                await this.startGame(game.id);
                return (await this.loadGame(game.id)) ?? game;
            }

            return game;
        }

        // Normal transition
        game.phase = next;
        game.phase_start_time = Date.now();
        game.phase_duration = PHASE_DURATIONS[next] ?? 0;
        await this.saveGame(game);
        return game;
    }

    async submitAnswer(playerId: string, gameId: string, answer: string): Promise<boolean> {
        const game = await this.loadGame(gameId);
        if (!game || game.phase !== "answering") return false;
        if (!game.players.includes(playerId)) return false;
        if (game.answers.some((a) => a.player_id === playerId)) return false;

        game.answers.push({
            player_id: playerId,
            answer,
            submitted_at: Date.now(),
        });
        await this.saveGame(game);

        // If all players answered, advance early
        if (game.answers.length >= game.players.length) {
            await this.advancePhase(game);
        }

        return true;
    }

    async submitVote(voterId: string, gameId: string, targetId: string): Promise<boolean> {
        const game = await this.loadGame(gameId);
        if (!game || game.phase !== "voting") return false;
        if (!game.players.includes(voterId)) return false;
        if (voterId === targetId) return false;
        if (game.votes.some((v) => v.voter_id === voterId)) return false;

        game.votes.push({ voter_id: voterId, target_id: targetId });
        await this.saveGame(game);

        // If all have voted, determine result and advance
        if (game.votes.length >= game.players.length) {
            this.determineRoundResult(game);
            await this.saveGame(game);
            await this.advancePhase(game);
        }

        return true;
    }

    private determineRoundResult(game: GameInstance): void {
        if (!game.secret_agent_id) return;
        // Prevent duplicate results for same round
        if (game.round_results.some((r) => r.round === game.round)) return;

        const voteCounts: Record<string, number> = {};
        for (const pid of game.players) {
            voteCounts[pid] = 0;
        }
        for (const vote of game.votes) {
            voteCounts[vote.target_id] = (voteCounts[vote.target_id] || 0) + 1;
        }

        const maxVotes = Math.max(...Object.values(voteCounts), 0);
        const playersWithMaxVotes = Object.entries(voteCounts)
            .filter(([, count]) => count === maxVotes)
            .map(([pid]) => pid);

        let outcome: RoundOutcome;
        const agentHasMostVotes = playersWithMaxVotes.includes(game.secret_agent_id);

        if (agentHasMostVotes && playersWithMaxVotes.length === 1) {
            outcome = "humans_win";
        } else if (agentHasMostVotes && playersWithMaxVotes.length > 1) {
            outcome = "tie";
        } else {
            outcome = "agent_wins";
        }

        if (outcome === "humans_win") {
            game.scores["humans"] = (game.scores["humans"] || 0) + 1;
        } else if (outcome === "agent_wins") {
            game.scores["agent"] = (game.scores["agent"] || 0) + 1;
        }

        game.round_results.push({
            round: game.round,
            question: game.question,
            outcome,
            secret_agent_id: game.secret_agent_id,
            most_voted_id: playersWithMaxVotes.length === 1 ? playersWithMaxVotes[0] : null,
            vote_counts: voteCounts,
        });
    }

    async getGame(gameId: string): Promise<GameInstance | undefined> {
        // Check and advance phase on every read
        const game = await this.checkAndAdvancePhase(gameId);
        return game ?? undefined;
    }

    async getAllGames(): Promise<GameInstance[]> {
        const ids = await store.smembers(GAMES_SET);
        const games: GameInstance[] = [];
        for (const id of ids) {
            const g = await this.checkAndAdvancePhase(id);
            if (g) games.push(g);
        }
        return games;
    }

    // ── Lobby State ──

    async getLobbyState(): Promise<LobbyState> {
        return {
            players: await this.getAllPlayers(),
            portals: this.getPortals(),
            games: await this.getAllGames(),
        };
    }

    // ── Cleanup ──

    async cleanupStalePlayers(): Promise<void> {
        // Obsolete: Cleanups are now done lazily within getAllPlayers()
    }
}

// Singleton instance (stateless — all state lives in Redis)
export const gameState = new GameState();
