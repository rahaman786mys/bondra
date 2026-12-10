// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { LoanDeskContract, LoanDesk, BondClient, ProtocolSettings } from "bondra-off-chain";
//
// Node-only helpers (reading the blueprint from disk, building a wallet from
// environment variables, persisting deployments, the CIP-113 core genesis
// tooling under ./cip113) live behind the "bondra-off-chain/node" subpath so
// they never reach a browser bundle.
export * from "./contract.js";
export * from "./settings.js";
export * from "./loan.js";
export * from "./bond.js";
export * from "./koios.js";
