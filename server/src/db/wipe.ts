import "dotenv/config";
import { wipeSchema } from "./wipe-schema.js";

await wipeSchema(process.env.DATABASE_URL!);
console.log("schema wiped");
