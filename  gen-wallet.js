// gen-wallet.js
const { ethers } = require("ethers");

function makeWallet() {
  const wallet = ethers.Wallet.createRandom();
  console.log("Address:", wallet.address);
  console.log("Private key:", wallet.privateKey);        // KEEP SECRET
  console.log("Mnemonic (12 words):", wallet.mnemonic.phrase); // KEEP SECRET
}

makeWallet();
