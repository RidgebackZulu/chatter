// chat-v3-inbox-cli.js
import readline from "readline";
import { Wallet } from "ethers";
import { Client, IdentifierKind, ConsentState } from "@xmtp/node-sdk";
import { getRandomValues } from "node:crypto";
import fs from "fs";

function buildXmtpSigner(wallet) {
  return {
    type: "EOA",
    getIdentifier: async () => ({
      identifier: wallet.address.toLowerCase(),
      identifierKind: IdentifierKind.Ethereum,
    }),
    signMessage: async (message) => {
      const sig = await wallet.signMessage(message);
      const hex = sig.startsWith("0x") ? sig.slice(2) : sig;
      const arr = new Uint8Array(hex.length / 2);
      for (let i = 0; i < arr.length; i++) arr[i] = parseInt(hex.substr(i * 2, 2), 16);
      return arr;
    },
  };
}

function textOf(msg) {
  if (typeof msg.content === "string") return msg.content;
  try { return JSON.stringify(msg.content); } catch { return String(msg.content); }
}

async function main() {
  const [privateKey, recipientInboxId, envArg] = process.argv.slice(2);
  if (!privateKey || !recipientInboxId) {
    console.log("Usage: node chat-v3-inbox-cli.js <PRIVATE_KEY> <RECIPIENT_INBOX_ID> [env]");
    process.exit(1);
  }

  const ENV = envArg || "dev"; // or "production"
  const wallet = new Wallet(privateKey);
  console.log(`Initializing XMTP v3 client (env: ${ENV}) for ${wallet.address}...`);

  const signer = buildXmtpSigner(wallet);
  const dbFile = `./xmtp_${wallet.address}.db`;
  if (fs.existsSync(dbFile)) {
    try { fs.unlinkSync(dbFile); console.log("🧹 Removed old local DB for a clean start."); } catch {}
  }
  const client = await Client.create(signer, {
    env: ENV,
    dbPath: dbFile,
    dbEncryptionKey: getRandomValues(new Uint8Array(32)),
    // appVersion is recommended in docs; add your app string if you have one
    appVersion: "chatter/1.0.0"
  });

  console.log(`✅ Signed in. Inbox ID: ${client.inboxId}`);

  // Open a DM to the peer's inbox ID
  const dm = await client.conversations.newDm(recipientInboxId);
  console.log(`💬 DM ready with ${recipientInboxId}. Type and press Enter to send.`);

  // ---- STREAM MESSAGES (v3 pattern: stream from client, filter to this DM) ----
  const stream = await client.conversations.streamAllMessages({
    consentStates: [ConsentState.Allowed], // stream allowed convos (recommended)
    onError: (e) => console.error("Stream error:", e),
  });

  (async () => {
    for await (const msg of stream) {
      // Filter messages for just this DM.
      // Many builds expose either msg.conversation?.peerInboxId OR msg.senderInboxId.
      const peerId = msg.conversation?.peerInboxId ?? msg.peerInboxId;
      const fromId = msg.senderInboxId;
      const isFromPeer = fromId === recipientInboxId;
      const isToPeer = peerId === recipientInboxId;

      if (!(isFromPeer || isToPeer)) continue;  // not our DM

      // Skip echo of our own messages if they come back via stream
      if (fromId === client.inboxId) continue;

      const at = msg.sent ?? new Date().toISOString();
      process.stdout.write(`\n📩 [${fromId?.slice(0, 10)}… @ ${at}]: ${textOf(msg)}\n> `);
    }
  })();

  // ---- SEND LOOP ----
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
  rl.prompt();
  rl.on("line", async (line) => {
    const text = line.trim();
    if (!text) return rl.prompt();
    try {
      // v3 send on the conversation object
      await dm.send(text);                                  // send optimistically
      await dm.publishMessages?.();                         // some builds require explicit publish (safe no-op if not)
      console.log(`📤 Sent: ${text}`);
    } catch (e) {
      console.error("Send error:", e);
    }
    rl.prompt();
  }).on("close", () => {
    console.log("\nExiting chat.");
    process.exit(0);
  });

  process.on("SIGINT", () => rl.close());
}

main().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});
