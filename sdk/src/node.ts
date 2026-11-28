import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { InterfaceAbi } from "ethers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sharedDir = path.resolve(__dirname, "../../shared");

export interface DeploymentInfo {
  network: string;
  chainId: number;
  sodaSigner: string;
  groupPx: string;
  groupParity: number;
  feeWei: string;
  deployer: string;
  deployTxHash: string;
  deployBlock: number;
  allowedChains: number[];
  deployedAt?: string;
}

export function loadDeployment(network: "local" | "fuji" | string): DeploymentInfo {
  const filePath = path.join(sharedDir, "deployments", `${network}.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Deployment file not found: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as DeploymentInfo;
}

export function loadAbi(contractName: "SodaSigner" | "VaultDemo"): InterfaceAbi {
  const filePath = path.join(sharedDir, "abi", `${contractName}.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`ABI file not found: ${filePath}. Run 'npm run compile' / deploy first.`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as InterfaceAbi;
}

export function loadVaultBytecode(): string {
  const filePath = path.join(sharedDir, "bytecode", "VaultDemo.json");
  if (!fs.existsSync(filePath)) {
    throw new Error(`Bytecode file not found: ${filePath}.`);
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as { bytecode: string };
  return parsed.bytecode;
}
