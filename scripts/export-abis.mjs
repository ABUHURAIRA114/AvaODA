import fs from "node:fs";

const base = "contracts/artifacts/contracts";
const soda = JSON.parse(
  fs.readFileSync(`${base}/SodaSigner.sol/SodaSigner.json`, "utf8")
);
const vault = JSON.parse(
  fs.readFileSync(`${base}/VaultDemo.sol/VaultDemo.json`, "utf8")
);

fs.mkdirSync("shared/abi", { recursive: true });
fs.mkdirSync("shared/bytecode", { recursive: true });
fs.writeFileSync(
  "shared/abi/SodaSigner.json",
  JSON.stringify(soda.abi, null, 2) + "\n"
);
fs.writeFileSync(
  "shared/abi/VaultDemo.json",
  JSON.stringify(vault.abi, null, 2) + "\n"
);
fs.writeFileSync(
  "shared/bytecode/VaultDemo.json",
  JSON.stringify({ bytecode: vault.bytecode }, null, 2) + "\n"
);
