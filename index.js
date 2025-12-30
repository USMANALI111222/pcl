#!/usr/bin/env node

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");

const chalk = require("chalk");
const Pino = require("pino");
const fs = require("fs");
const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

let sock;
let allGroups = [];

// ---------- UTILS ----------
const ask = q => new Promise(res => rl.question(q, ans => res(ans.trim())));

// ---------- ADMIN FUNCTIONS ----------
async function promoteAdmin(sock, groupJid, number) {
  try {
    await sock.groupParticipantsUpdate(groupJid, [number + "@s.whatsapp.net"], "promote");
    console.log(chalk.green("✅ Admin promoted:", number));
  } catch (e) {
    console.log(chalk.red("❌ Promote failed:", e.message));
  }
}

async function demoteAdmin(sock, groupJid, number) {
  try {
    await sock.groupParticipantsUpdate(groupJid, [number + "@s.whatsapp.net"], "demote");
    console.log(chalk.yellow("⚠ Admin demoted:", number));
  } catch (e) {
    console.log(chalk.red("❌ Demote failed:", e.message));
  }
}

// ---------- AUTO INFO ----------
async function autoInfo(sock) {
  console.log("\n" + "=".repeat(30));
  console.log(chalk.blue("📌 AUTO INFO"));

  // Own number
  const me = sock.user;
  console.log("• Your Number:", me.id.split(":")[0]);

  // Groups
  const groups = await sock.groupFetchAllParticipating();
  allGroups = Object.entries(groups);

  console.log("\n• Your Groups:");
  allGroups.forEach(([jid, g], i) => {
    const adminCount = g.participants.filter(p => p.admin).length;
    console.log(`${i + 1}) ${g.subject} → Admins: ${adminCount}`);
  });

  // Save to file
  const logData = {
    number: me.id.split(":")[0],
    groups: allGroups.map(([jid, g]) => ({
      jid,
      subject: g.subject,
      admins: g.participants.filter(p => p.admin).map(p => p.id.split("@")[0])
    }))
  };
  fs.writeFileSync("auto_info.json", JSON.stringify(logData, null, 2));
  console.log("\n✅ Info saved to auto_info.json");
  console.log("=".repeat(30) + "\n");
}

// ---------- MENU ----------
async function mainMenu() {
  console.log(chalk.cyan(`
============================
1) Check All Messages
2) Promote Admin
3) Demote Admin
0) Exit
============================
`));

  const choice = await ask("Choose option: ");

  if (choice === "1") {
    console.log(chalk.green("✔ Message logging already active"));
    return backMenu();
  }

  if (choice === "2") return promoteFlow();
  if (choice === "3") return demoteFlow();
  if (choice === "0") process.exit(0);

  console.log(chalk.red("Invalid option"));
  backMenu();
}

async function backMenu() {
  console.log(`
1) Choose another option
0) Exit
`);
  const c = await ask("> ");
  if (c === "1") return mainMenu();
  process.exit(0);
}

// ---------- GROUP LIST ----------
async function loadGroups() {
  const groups = await sock.groupFetchAllParticipating();
  allGroups = Object.entries(groups);

  console.log(chalk.yellow("\nYour Groups:\n"));
  allGroups.forEach(([jid, g], i) => {
    console.log(`${i + 1}) ${g.subject}`);
  });
}

// ---------- PROMOTE ----------
async function promoteFlow() {
  await loadGroups();
  const g = await ask("\nSelect group number: ");
  const number = await ask("Enter number (92xxxxxxxxxx): ");
  const groupJid = allGroups[g - 1][0];

  await promoteAdmin(sock, groupJid, number);
  backMenu();
}

// ---------- DEMOTE ----------
async function demoteFlow() {
  await loadGroups();
  const g = await ask("\nSelect group number: ");
  const number = await ask("Enter number (92xxxxxxxxxx): ");
  const groupJid = allGroups[g - 1][0];

  await demoteAdmin(sock, groupJid, number);
  backMenu();
}

// ---------- START BOT ----------
async function start() {
  const { state, saveCreds } = await useMultiFileAuthState("auth_info");
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    auth: state,
    version,
    logger: Pino({ level: "silent" })
  });

  sock.ev.on("creds.update", saveCreds);

  if (!state.creds.registered) {
    const num = await ask("Enter WhatsApp number (923xxxxxxxxx): ");
    const code = await sock.requestPairingCode(num);
    console.log(chalk.green("\nPAIRING CODE:"), code);
    console.log("WhatsApp → Linked Devices → Enter Code\n");
  }

  sock.ev.on("connection.update", (update) => {
    const { connection } = update;
    if (connection === "open") {
      console.log(chalk.green("\n✅ CONNECTED TO WHATSAPP"));

      // ---------- AUTO INFO ----------
      autoInfo(sock);

      // ---------- MENU ----------
      mainMenu();
    }

    if (connection === "close" &&
        update.lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut) {
      start();
    }
  });

  // MESSAGE LOGGER
  sock.ev.on("messages.upsert", ({ messages }) => {
    const m = messages[0];
    if (!m.message) return;
    console.log(chalk.gray("[MSG]", m.key.remoteJid));
  });
}

start();