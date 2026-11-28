import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({
  path: path.resolve(__dirname, process.env.ENV_FILE || "../.env.local"),
});
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const DEPLOYER_KEY = process.env.DEPLOYER_KEY;
const validKey =
  DEPLOYER_KEY && /^0x[0-9a-fA-F]{64}$/.test(DEPLOYER_KEY) ? [DEPLOYER_KEY] : [];

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      evmVersion: "paris",
      viaIR: true,
    },
  },
  networks: {
    hardhat: {
      chainId: Number(process.env.LOCAL_CHAIN_ID || "31337"),
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    fuji: {
      url: process.env.HOST_RPC_URL || "https://api.avax-test.network/ext/bc/C/rpc",
      chainId: 43113,
      accounts: validKey,
    },
  },
};

export default config;
