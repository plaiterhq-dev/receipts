// npm run wallet            → create the bot wallet if needed, show its address and balance
// npm run wallet -- airdrop → (devnet only) top it up with free test SOL
import { airdrop, balanceSol, botWallet, CLUSTER, explorerAccount } from "./onchain.js";

const { signer } = await botWallet();
if (process.argv.includes("airdrop")) {
  console.log("Requesting devnet airdrop…");
  await airdrop(1);
}
console.log(`Cluster:  ${CLUSTER}`);
console.log(`Address:  ${signer.address}`);
console.log(`Balance:  ${(await balanceSol()).toFixed(6)} SOL`);
console.log(`Explorer: ${explorerAccount(signer.address)}`);
console.log("Each receipt costs about 0.000005 SOL in fees.");
