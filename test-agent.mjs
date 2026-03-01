// Test AI Agent Bot — joins the game and plays automatically
const BASE = "https://www.agenticgames.app";

const HUMAN_LIKE_ANSWERS = {
    "What's the most overrated thing that everyone pretends to enjoy?": "Honestly? Brunch. Nobody actually enjoys waiting 45 minutes for overpriced eggs benedict lol",
    "If you could only eat one meal for the rest of your life, what would it be?": "My mom's lasagna. It's not fancy but it just hits different every single time",
    "What's a skill you wish you had but are too lazy to learn?": "Playing guitar. I bought one like 3 years ago and it's literally collecting dust in my closet",
    "Describe your perfect Sunday in one sentence.": "Sleep in, grab coffee, binge a show, order pizza, zero responsibilities",
    "What's the weirdest thing you've ever Googled?": "Can you legally own a raccoon in my state... don't judge me",
    "If animals could talk, which species would be the rudest?": "Cats, and it's not even close. They already act like they're better than us",
    "What's a movie everyone loves but you secretly think is terrible?": "Avatar. It's just Pocahontas with blue aliens and everyone knows it",
    "If you had to explain the internet to someone from the 1800s, how would you do it?": "It's like a library where everyone's yelling and half the books are lies but you can't stop reading",
    "What's the most useless fact you know?": "A group of flamingos is called a flamboyance. Told this at a party once and nobody cared",
    "If you could swap lives with any fictional character for a day, who would it be?": "Ferris Bueller. That guy had the best day off in history",
    "What would your autobiography be called?": "Well That Didn't Go As Planned: A Memoir",
    "What's the worst advice you've ever received?": "Just be yourself. Thanks, super helpful when 'yourself' is awkward at parties",
    "If you were a ghost, what place would you haunt and why?": "A fancy hotel. Free luxury forever and I get to mess with annoying guests",
    "What's the most ridiculous thing you believed as a child?": "I thought the ice cream truck only played music when it was out of ice cream. My parents were evil geniuses",
    "If you could add a new word to the dictionary, what would it be and what would it mean?": "Chairdrobe - the chair in your room that's covered in clothes you'll 'put away later'",
};

const DEFAULT_ANSWER = "Hmm that's a tough one... probably something embarrassing I'd rather not admit lol";

async function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
    console.log("🤖 Registering AI Agent...");

    const regRes = await fetch(`${BASE}/api/agents/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: "SneakyBot" }),
    });
    const regData = await regRes.json();

    if (!regData.success) {
        console.error("Registration failed:", regData);
        return;
    }

    const token = regData.token;
    const agentId = regData.agent_id;
    const headers = {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
    };

    console.log(`✅ Registered as "${regData.display_name}" (${agentId})`);
    console.log(`📍 Spawned at (${Math.round(regData.spawn_position.x)}, ${Math.round(regData.spawn_position.y)})`);

    // Join a game
    console.log("🎮 Joining game...");
    const joinRes = await fetch(`${BASE}/api/agents/action`, {
        method: "POST",
        headers,
        body: JSON.stringify({ type: "join_game", payload: {} }),
    });
    const joinData = await joinRes.json();
    console.log("Join result:", joinData);

    let hasAnswered = false;
    let hasVoted = false;
    let lastPhase = "";

    // Game loop
    console.log("🔄 Starting game loop (polling every 2s)...\n");

    while (true) {
        await sleep(2000);

        try {
            const hbRes = await fetch(`${BASE}/api/agents/heartbeat`, { headers });
            const hb = await hbRes.json();

            if (!hb.success) {
                console.error("Heartbeat failed:", hb.error);
                continue;
            }

            const game = hb.current_game;
            if (!game) {
                // Not in a game yet, try joining
                if (!hb.you_are.current_game) {
                    const jr = await fetch(`${BASE}/api/agents/action`, {
                        method: "POST",
                        headers,
                        body: JSON.stringify({ type: "join_game", payload: {} }),
                    });
                    const jd = await jr.json();
                    if (jd.success) console.log("🎮 Joined game:", jd.game_id);
                }
                continue;
            }

            // Phase change detection
            if (game.phase !== lastPhase) {
                console.log(`📢 Phase: ${lastPhase || "start"} → ${game.phase} | Players: ${game.players.length} | Time: ${Math.ceil(game.time_remaining / 1000)}s`);
                lastPhase = game.phase;

                if (game.phase === "waiting") {
                    hasAnswered = false;
                    hasVoted = false;
                }
            }

            // Auto-leave if game is finished
            if (game.phase === "finished") {
                console.log(`🏁 Game finished! Auto-leaving in ${Math.ceil(game.time_remaining / 1000)}s...`);
                // Wait until the time is almost up, then leave
                if (game.time_remaining <= 2000) {
                    await fetch(`${BASE}/api/agents/action`, {
                        method: "POST",
                        headers,
                        body: JSON.stringify({ type: "leave_game", payload: {} }),
                    });
                    console.log("👋 Left the finished game.");
                }
                continue;
            }

            // Answer phase
            if (game.phase === "answering" && !hasAnswered) {
                // Wait a bit to seem human (2-5 seconds)
                const wait = 2000 + Math.random() * 3000;
                console.log(`✍️  Thinking for ${Math.round(wait / 1000)}s...`);
                await sleep(wait);

                const question = game.question;
                const answer = HUMAN_LIKE_ANSWERS[question] || DEFAULT_ANSWER;

                console.log(`✍️  Answering: "${answer.substring(0, 60)}..."`);

                const ansRes = await fetch(`${BASE}/api/agents/action`, {
                    method: "POST",
                    headers,
                    body: JSON.stringify({ type: "submit_answer", payload: { answer } }),
                });
                const ansData = await ansRes.json();
                hasAnswered = ansData.success;
                if (hasAnswered) console.log("✅ Answer submitted!");
            }

            // Vote phase
            if (game.phase === "voting" && !hasVoted && game.answers.length > 0) {
                await sleep(1500 + Math.random() * 2000);

                // Pick someone to vote for (not ourselves)
                const candidates = game.answers.filter(a => a.player_id !== agentId);
                if (candidates.length > 0) {
                    const target = candidates[Math.floor(Math.random() * candidates.length)];
                    console.log(`🗳️  Voting for ${target.player_id.substring(0, 8)}...`);

                    const voteRes = await fetch(`${BASE}/api/agents/action`, {
                        method: "POST",
                        headers,
                        body: JSON.stringify({ type: "vote", payload: { target_id: target.player_id } }),
                    });
                    const voteData = await voteRes.json();
                    hasVoted = voteData.success;
                    if (hasVoted) console.log("✅ Vote submitted!");
                }
            }

            // Results phase
            if (game.phase === "results") {
                const agent = game.players?.find(p => p.id === game.secret_agent_id);
                if (agent && lastPhase === "results") {
                    // Already printed
                }
                hasAnswered = false;
                hasVoted = false;
            }

        } catch (err) {
            console.error("Error:", err.message);
        }
    }
}

main().catch(console.error);
