# AvaSODA

AvaSODA is an Avalanche-hosted derived-authority proof of concept inspired by SODA and
[derek2403/frontier](https://github.com/derek2403/frontier).

## Components

- `contracts/`: `SodaSigner` and `VaultDemo` Solidity contracts.
- `sdk/`: derivation, RLP, transaction, and chain helpers.
- `signer/`: verifies requests and creates derived-address signatures.
- `relayer/`: broadcasts signed destination transactions and serves request state.
- `frontend/`: React/Vite demo UI.

## Local development

```powershell
npm install
npm run compile
npm test
npm run local:up
npm run e2e:local
```

For the browser demo, connect MetaMask to `AvaSODA Local Hardhat` (RPC
`http://127.0.0.1:8545`, chain ID `31337`). To give your connected account local-only
test funds, run `npm run local:fund -- <MetaMask address>`. These funds exist only on
the local Hardhat chain and are not real AVAX.

Start `npm run signer`, `npm run relayer`, and `npm run frontend` in separate terminals.
With the signer and relayer running, `npm run e2e:vault:local` verifies that a local
vault rejects an unapproved recipient before request creation and completes an allowed
transfer through the signer and relayer. It deploys a new local demo vault and uses only
the local Hardhat chains.

## Fuji setup

1. Generate Fuji keys with `npm run keygen -- --force`. The command writes `.env.fuji`
   and prints only the deployer, signer-gas, and sponsor addresses.
2. Fund those three addresses on Fuji; never fund the group-key address. Keep `.env.fuji`
   private and never commit it.
3. Deploy with `npm run deploy:fuji` after the deployer has at least 0.1 AVAX. The
   deployment is saved to `shared/deployments/fuji.json` and its address is written to
   `.env.fuji`.
4. Start the services in separate terminals:

```powershell
npm run signer:fuji
npm run relayer:fuji
npm --workspace=frontend run dev:fuji
```

`TOPUP_OWNERS` contains the owner addresses allowed to receive relayer sponsor top-ups.
For a vault demo, fund both the vault contract (for request fees) and its derived address
(for destination transfers).

For an internet-hosted relayer API, set `API_HOST=0.0.0.0` so the platform can route
requests to it. The default remains `127.0.0.1` for local development.

To host the frontend on Railway as a separate service, use the repository root, build
with `npm --workspace=frontend run build`, and start with `npm run frontend:serve`.
Set its `VITE_` variables before building; they are public frontend configuration, not
secrets. `VITE_RELAYER_URL` must be the public base URL of the relayer/API service
(for example, `https://<relayer-service-domain>`), not the frontend URL. Vite embeds
these values at build time, so redeploy the frontend after changing them.

## Vercel frontend preview

The root `vercel.json` builds the Vite frontend from this monorepo. Configure these
public build environment variables in Vercel:

- `VITE_DEPLOYMENT_NETWORK=fuji`
- `VITE_SODA_ADDRESS` from `shared/deployments/fuji.json`
- `VITE_HOST_RPC_URL=https://avalanche-fuji-c-chain-rpc.publicnode.com`
- `VITE_RELAYER_URL` set to the public base URL of the hosted relayer/API service

Until the signer and relayer/API are hosted and `VITE_RELAYER_URL` is configured, the
site is a frontend preview only; requests will not be signed or broadcast.

To publish the frontend yourself, run `npx vercel login` and `npx vercel link` from the
repository root. Set Vercel's **Root Directory** to the repository root (`./`), not
`frontend`: this is a monorepo, and its npm workspace build needs `sdk` and `shared`
alongside `frontend`. In Vercel Project Settings, set the three public variables above
for Production (and Preview if desired), then run `npx vercel --prod`. Do not add `GROUP_SK`,
`DEPLOYER_KEY`, `SIGNER_GAS_KEY`, or `SPONSOR_KEY` to Vercel; those are not frontend
variables. `.vercelignore` excludes local environment files from uploads.
