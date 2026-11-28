import { JsonRpcProvider, formatEther, isAddress, parseEther, toBeHex } from "ethers";

async function main() {
  const address = process.argv[2];
  if (!address || !isAddress(address)) {
    throw new Error("Usage: npm run local:fund -- <MetaMask address>");
  }

  const provider = new JsonRpcProvider("http://127.0.0.1:8545");
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== 31337) {
    throw new Error(`Refusing to fund wallet on chain ${network.chainId}; expected local chain 31337.`);
  }

  const amount = parseEther("100");
  await provider.send("hardhat_setBalance", [address, toBeHex(amount)]);
  const balance = await provider.getBalance(address);
  console.log(`Local-only balance for ${address}: ${formatEther(balance)} AVAX on chain 31337.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
