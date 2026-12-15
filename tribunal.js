
const fs = require("fs");
const path = require("path");

const CATEGORIES = [
  "pozy", "pc", "net", "server",
  "bait", "mate", "skill", "azar"
];

const VOTING_SECONDS = 30;
const DATA_FILE = path.join(__dirname, "tribunal.json");

const DESCRIPTIONS = {
  pozy: "culpa do Pozy",
  pc: "culpa do PC",
  net: "culpa da net",
  server: "culpa dos servidores",
  bait: "bait",
  mate: "culpa do mate",
  skill: "falta de skill",
  azar: "azar"
};

// Categorias que fazem rodar a roleta quando são declaradas culpadas.
// Por defeito só "pozy": se a culpa for da net, do servidor, etc., não há castigo.
// Pode ser alterado no .env, por exemplo: TRIBUNAL_ROULETTE_CATEGORIES=pozy,skill
const ROULETTE_CATEGORIES = String(process.env.TRIBUNAL_ROULETTE_CATEGORIES || "pozy")
  .split(",")
  .map(name => name.trim().toLowerCase())
  .filter(name => CATEGORIES.includes(name));

function emptyData() {
  return {
    totalCases: 0,
    totals: Object.fromEntries(CATEGORIES.map(name => [name, 0])),
    cases: []
  };
}

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    const initial = emptyData();
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }

  try {
    const saved = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    const defaults = emptyData();

    return {
      ...defaults,
      ...saved,
      totals: { ...defaults.totals, ...(saved.totals || {}) },
      cases: Array.isArray(saved.cases) ? saved.cases : []
    };
  } catch {
    throw new Error(
      `Não foi possível ler ${DATA_FILE}. Verifica o tribunal.json antes de continuar.`
    );
  }
}

let data;

try {
  data = loadData();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

let activeCase = null;
let timer = null;

let nextCaseId =
  data.cases.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;

function saveData() {
  const temporaryFile = `${DATA_FILE}.tmp`;

  fs.writeFileSync(temporaryFile, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(temporaryFile, DATA_FILE);
}

function categoryCommands() {
  return CATEGORIES.map(name => `!culpado ${name}`).join(" | ");
}

async function openTribunal(client, target, tags, isBroadcaster, onVerdict) {
  if (!isBroadcaster(tags)) {
    await client.say(target, "⚖️ Só o pozy pode abrir um julgamento!");
    return;
  }

  if (activeCase) {
    await client.say(target, "⚖️ Já há um julgamento em curso!");
    return;
  }

  activeCase = {
    id: nextCaseId++,
    openedAt: new Date().toISOString(),
    votes: new Map()
  };

  await client.say(
    target,
    `⚖️ TRIBUNAL DO POZY — CASO #${activeCase.id}! Quem é o culpado? ` +
    `${categoryCommands()} — 1 voto por pessoa; têm ${VOTING_SECONDS}s!`
  );

  timer = setTimeout(() => {
    closeTribunal(client, target, onVerdict).catch(error => {
      console.error("Erro ao fechar o tribunal:", error);
    });
  }, VOTING_SECONDS * 1000);
}

async function vote(client, target, tags, category) {
  if (!activeCase) {
    await client.say(target, "⚖️ Não há julgamento aberto. Usa !tribunal quando o pozy abrir um caso.");
    return;
  }

  if (!CATEGORIES.includes(category)) {
    await client.say(target, `Categoria inválida. Opções: ${categoryCommands()}`);
    return;
  }

  const username = String(tags.username || "").toLowerCase();
  if (!username) return;

  if (activeCase.votes.has(username)) {
    await client.say(target, `@${username}, já votaste neste julgamento! Só podes votar uma vez.`);
    return;
  }

  activeCase.votes.set(username, category);
  await client.say(target, `@${username} votou em ${category}. ⚖️`);
}

async function closeTribunal(client, target, onVerdict) {
  if (!activeCase) return;

  if (timer) clearTimeout(timer);
  timer = null;

  const currentCase = activeCase;
  activeCase = null;

  const voteCounts = Object.fromEntries(
    CATEGORIES.map(category => [category, 0])
  );

  for (const category of currentCase.votes.values()) {
    voteCounts[category]++;
  }

  const totalVotes = currentCase.votes.size;
  const highest = Math.max(0, ...Object.values(voteCounts));
  const winners = CATEGORIES.filter(
    category => highest > 0 && voteCounts[category] === highest
  );

  let winner = null;
  let verdict = "inconclusivo";

  if (totalVotes > 0 && winners.length === 1) {
    winner = winners[0];
    verdict = "culpado";
    data.totals[winner] = (Number(data.totals[winner]) || 0) + 1;
  }

  data.totalCases++;

  data.cases.push({
    id: currentCase.id,
    openedAt: currentCase.openedAt,
    closedAt: new Date().toISOString(),
    totalVotes,
    voteCounts,
    verdict,
    winner
  });

  // Mantém todos os casos no histórico, sem limite.
  saveData();

  if (winner) {
    await client.say(
      target,
      `⚖️ VEREDICTO DO CASO #${currentCase.id}: CULPADO — ${winner}! ` +
      `${voteCounts[winner]}/${totalVotes} votos. ` +
      `${winner} já soma ${data.totals[winner]} crime(s) no registo criminal!`
    );

    if (!ROULETTE_CATEGORIES.includes(winner)) {
      await client.say(
        target,
        `🍀 O Pozy escapa à roleta desta vez — veredicto: ${DESCRIPTIONS[winner]}.`
      );
      return;
    }

    if (typeof onVerdict === "function") {
      try {
        await onVerdict({ caseId: currentCase.id, winner, voteCounts, totalVotes });
      } catch (error) {
        console.error("Não foi possível acionar a roleta:", error);
      }
    }
    return;
  }

  if (totalVotes === 0) {
    await client.say(
      target,
      `⚖️ Caso #${currentCase.id} inconclusivo: ninguém votou. Não foi adicionado nenhum crime.`
    );
    return;
  }

  const tied = winners
    .map(name => `${name} (${voteCounts[name]})`)
    .join(", ");

  await client.say(
    target,
    `⚖️ Caso #${currentCase.id} inconclusivo! Empate entre ${tied}. Não foi adicionado nenhum crime.`
  );
}


async function showCrimes(client, target) {
  const history = CATEGORIES
    .map(category => `${DESCRIPTIONS[category]}: ${data.totals[category]}`)
    .join(" | ");

  await client.say(target, `📋 Registo criminal: ${history}`);
}


async function showLastCase(client, target) {
  const lastCase = data.cases[data.cases.length - 1];

  if (!lastCase) {
    await client.say(target, "⚖️ Ainda não há casos no histórico do tribunal.");
    return;
  }

  const date = new Date(lastCase.closedAt).toLocaleString("pt-PT", {
    dateStyle: "short",
    timeStyle: "short"
  });

  if (lastCase.winner) {
    await client.say(
      target,
      `⚖️ Último caso #${lastCase.id} (${date}): culpado ${lastCase.winner}, ` +
      `${lastCase.voteCounts[lastCase.winner]} voto(s) em ${lastCase.totalVotes}.`
    );
  } else {
    await client.say(
      target,
      `⚖️ Último caso #${lastCase.id} (${date}): inconclusivo, ${lastCase.totalVotes} voto(s).`
    );
  }
}

async function handleMessage(client, target, tags, message, isBroadcaster, onVerdict) {
  const text = String(message || "").trim().toLowerCase();

  if (text === "!tribunal") {
    await openTribunal(client, target, tags, isBroadcaster, onVerdict);
    return true;
  }

  if (text === "!crimes") {
    await showCrimes(client, target);
    return true;
  }

  if (text === "!ultimocaso") {
    await showLastCase(client, target);
    return true;
  }

  if (text === "!culpado") {
    await client.say(target, `⚖️ Vota com !culpado nome. Opções: ${categoryCommands()}`);
    return true;
  }

  const match = text.match(/^!culpado\s+([a-z]+)$/);

  if (match) {
    await vote(client, target, tags, match[1]);
    return true;
  }

  return false;
}

module.exports = { handleMessage };
