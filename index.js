
require("dotenv").config();
const tmi = require("tmi.js");
const http = require("http");
const tribunal = require("./tribunal");

const required = [
  "TWITCH_BOT_USERNAME",
  "TWITCH_OAUTH_TOKEN",
  "TWITCH_CHANNEL",
  "GEMINI_API_KEY"
];

const missing = required.filter((key) => !process.env[key]);

if (missing.length) {
  console.error(`Faltam variáveis no ficheiro .env: ${missing.join(", ")}`);
  process.exit(1);
}

const channel = process.env.TWITCH_CHANNEL
  .replace(/^#/, "")
  .trim()
  .toLowerCase();

const timeoutSeconds = Math.max(
  15,
  Number(process.env.QUIZ_TIMEOUT_SECONDS || 90)
);

const cooldownSeconds = Math.max(
  0,
  Number(process.env.QUIZ_COOLDOWN_SECONDS || 10)
);

const geminiModel = process.env.GEMINI_MODEL || "gemini-3.8-flash";

const client = new tmi.Client({
  options: { debug: false },
  identity: {
    username: process.env.TWITCH_BOT_USERNAME,
    password: process.env.TWITCH_OAUTH_TOKEN
  },
  channels: [channel]
});

// Ponte local entre o Tribunal e o Browser Source do OBS.
const OVERLAY_PORT = Math.max(1, Number(process.env.OVERLAY_PORT || 8765));
let latestWheelEvent = null;
let wheelEventId = 0;

const overlayServer = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  if (req.method === "GET" && req.url === "/event") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify(latestWheelEvent));
  }
  if (req.method === "POST" && req.url === "/spin") {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      try {
        const payload = JSON.parse(body || "{}");
        latestWheelEvent = {
          id: ++wheelEventId,
          caseId: payload.caseId,
          guilty: payload.winner,
          // Índice sorteado pelo bot: garante que o overlay para no mesmo
          // castigo que é anunciado no chat.
          index: Number.isInteger(payload.index) ? payload.index : null,
          at: Date.now()
        };
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, id: wheelEventId }));
        console.log(`Roleta acionada pelo caso #${payload.caseId} (${payload.winner}).`);
      } catch {
        res.writeHead(400);
        res.end("JSON inválido");
      }
    });
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

overlayServer.listen(OVERLAY_PORT, "127.0.0.1", () => {
  console.log(`Ponte da roleta ativa em http://127.0.0.1:${OVERLAY_PORT}`);
});

const wheelConsequences = [
  "Doar 20€ a um viewer",
  "Dar uma skin aleatória de CS2",
  "Beber azeite",
  "Beber gema de ovo",
  "FACEIT com arma escolhida pelo chat",
  "O chat decide o castigo",
  "IMPUNE",
  "O chat escolhe a mira",
  "Comer uma fatia de limão",
  "Karaoke obrigatório"
];

async function triggerWheelOnVerdict(verdict, target) {
  const index = Math.floor(Math.random() * wheelConsequences.length);
  const response = await fetch(`http://127.0.0.1:${OVERLAY_PORT}/spin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...verdict, index })
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  await client.say(target, `🎡 A roleta decidiu: ${wheelConsequences[index]}!`);
}

let activeQuiz = null;
let generatingQuiz = false;
let lastQuizStartedAt = 0;
let timeoutHandle = null;

function normalizeAnswer(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isBroadcaster(tags) {
  const username = String(tags.username || "").toLowerCase();

  return (
    (tags.badges && tags.badges.broadcaster === "1") ||
    username === channel
  );
}

function parseJson(text) {
  const cleaned = String(text || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  return JSON.parse(cleaned);
}

async function generateQuestion() {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/` +
    `${geminiModel}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": process.env.GEMINI_API_KEY
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{
          text: [
            "És o criador de perguntas de um quiz de uma live Twitch portuguesa.",
            "Escreve sempre em português de Portugal.",
            "Escolhe aleatoriamente um tema entre conhecimentos gerais, cultura pop, cinema, música, ciência, geografia, história, tecnologia e videojogos.",
            "Cria uma pergunta divertida, surpreendente e adequada a uma live de gaming.",
            "A resposta deve ser factual, objetiva, curta e inequívoca.",
            "Não faças perguntas de opinião, adivinhas ambíguas ou perguntas ofensivas.",
            "Devolve apenas JSON válido neste formato:",
            '{"question":"pergunta","answer":"resposta principal","accepted_answers":["variante 1","variante 2"]}',
            "Inclui entre 1 e 5 variantes realmente corretas.",
            "Não incluas respostas erradas nas variantes."
          ].join(" ")
        }]
      },
      contents: [{
        role: "user",
        parts: [{
          text: "Cria uma pergunta nova. Não reveles a resposta na pergunta."
        }]
      }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.9,
        maxOutputTokens: 300
      }
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error?.message || `Erro HTTP ${response.status}`);
  }

  const output = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("");

  if (!output) {
    throw new Error("A Gemini não devolveu conteúdo.");
  }

  const quiz = parseJson(output);

  if (
    !quiz ||
    typeof quiz.question !== "string" ||
    typeof quiz.answer !== "string" ||
    !Array.isArray(quiz.accepted_answers)
  ) {
    throw new Error("A IA devolveu uma pergunta num formato inválido.");
  }

  const acceptedAnswers = [quiz.answer, ...quiz.accepted_answers]
    .filter((item) => typeof item === "string" && item.trim())
    .map(normalizeAnswer)
    .filter(Boolean);

  if (!quiz.question.trim() || acceptedAnswers.length === 0) {
    throw new Error("Pergunta ou resposta vazia.");
  }

  return {
    question: quiz.question.trim(),
    answer: quiz.answer.trim(),
    acceptedAnswers: [...new Set(acceptedAnswers)]
  };
}

async function startQuiz(target) {
  if (activeQuiz) {
    await client.say(target, "Já há uma pergunta a decorrer! Respondam no chat.");
    return;
  }

  if (generatingQuiz) {
    await client.say(target, "Estou a preparar a pergunta. Um segundo!");
    return;
  }

  const remainingMs =
    cooldownSeconds * 1000 - (Date.now() - lastQuizStartedAt);

  if (remainingMs > 0) {
    await client.say(
      target,
      `Espera ${Math.ceil(remainingMs / 1000)}s antes de iniciares outra ronda.`
    );
    return;
  }

  generatingQuiz = true;
  lastQuizStartedAt = Date.now();

  try {
    await client.say(target, "O POZY QUIZ está a preparar uma pergunta...");

    const quiz = await generateQuestion();

    activeQuiz = {
      ...quiz,
      startedAt: Date.now()
    };

    await client.say(
      target,
      `QUIZ DO POZY: ${activeQuiz.question} — tens ${timeoutSeconds}s para acertar!`
    );

    timeoutHandle = setTimeout(async () => {
      if (!activeQuiz) return;

      const answer = activeQuiz.answer;
      activeQuiz = null;
      timeoutHandle = null;

      await client.say(target, `Acabou o tempo! A resposta era: ${answer}`);
    }, timeoutSeconds * 1000);
  } catch (error) {
    console.error("Erro ao gerar a pergunta:", error);
    activeQuiz = null;

    await client.say(
      target,
      "Não consegui gerar uma pergunta. Verifica a configuração da Gemini API."
    );
  } finally {
    generatingQuiz = false;
  }
}

client.on("message", async (target, tags, message, self) => {
  const text = String(message || "").trim();
  if (!text) return;

  // Permite que a própria conta do streamer use estes comandos.
  if (text.toLowerCase() === "!quiz") {
    if (isBroadcaster(tags)) await startQuiz(target);
    return;
  }

  if (text.toLowerCase() === "!quizstop") {
    if (!isBroadcaster(tags)) return;

    if (timeoutHandle) clearTimeout(timeoutHandle);
    timeoutHandle = null;
    activeQuiz = null;
    generatingQuiz = false;

    await client.say(target, "Ronda terminada pelo streamer.");
    return;
  }

  // Comandos do Tribunal do Pozy
  const handledByTribunal = await tribunal.handleMessage(
    client,
    target,
    tags,
    text,
    isBroadcaster,
    (verdict) => triggerWheelOnVerdict(verdict, target)
  );

  if (handledByTribunal) return;

  // As mensagens automáticas do próprio bot nunca contam como respostas.
  if (self) return;

  if (!activeQuiz) return;

  const guess = normalizeAnswer(text);
  if (!guess || !activeQuiz.acceptedAnswers.includes(guess)) return;

  const answer = activeQuiz.answer;
  const winner = tags.username || "viewer";

  activeQuiz = null;

  if (timeoutHandle) clearTimeout(timeoutHandle);
  timeoutHandle = null;

  await client.say(
    target,
    `@${winner} foi o primeiro a acertar! A resposta era: ${answer} 🎉`
  );
});

client.on("connected", (address, port) => {
  console.log(`Ligado à Twitch em ${address}:${port} — canal: #${channel}`);
  console.log("O broadcaster pode usar !quiz e !quizstop.");
});

client.on("disconnected", (reason) => {
  console.warn("Desligado da Twitch:", reason);
});

client.connect().catch((error) => {
  console.error("Não foi possível ligar à Twitch:", error);
  process.exit(1);
});
