// xmtp_signin.js
import { Wallet } from "ethers";
import { Client, IdentifierKind } from "@xmtp/node-sdk";
import { getRandomValues } from "node:crypto";
import fs from "fs";
import path from "path";

async function buildXmtpSigner(wallet) {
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
      for (let i = 0; i < arr.length; i++) {
        arr[i] = parseInt(hex.substr(i * 2, 2), 16);
      }
      return arr;
    },
  };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length < 1) {
    console.log("Usage: node xmtp_signin.js <PRIVATE_KEY> [env]");
    console.log("Example: node xmtp_signin.js 0xabc123... dev");
    process.exit(1);
  }

  const [privateKey, envArg] = argv;
  const ENV = envArg || "dev";  // or "production"

  const wallet = new Wallet(privateKey);
  console.log(`Wallet address: ${wallet.address}`);

  const signer = await buildXmtpSigner(wallet);

  // Provide a local database path & encryption key for persistence
  const dbFile = path.resolve(`./xmtp_db_${wallet.address}.db`);
  const dbEncryptionKey = getRandomValues(new Uint8Array(32));

  // If a previous corrupt DB exists, optionally remove it
  if (fs.existsSync(dbFile)) {
    console.log(`Removing existing database file: ${dbFile}`);
    fs.unlinkSync(dbFile);
  }

  console.log(`Creating XMTP client (env: ${ENV})...`);
  const client = await Client.create(signer, {
    env: ENV,
    dbPath: dbFile,
    dbEncryptionKey,
  });

  console.log("✅ XMTP client created.");
  console.log(`Inbox ID for this address: ${client.inboxId}`);
  console.log("You are now signed in as this XMTP-enabled address.");

  // Optionally list conversations
  const conversations = await client.conversations.list();
  console.log(`Found ${conversations.length} conversations.`);
  conversations.forEach((c, i) => {
    console.log(`  [${i}] inboxId: ${c.peerAddress || c.peerInboxId}, created: ${c.createdAt}`);
  });

  // Keep process alive for manual testing
  console.log("\nPress Ctrl+C to exit.");
}

main().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});
