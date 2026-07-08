import mongoose from "mongoose";
import { collections, transform, validate } from "./transform.js";

const apply = process.argv.includes("--apply");
let db;
let pg;
try {
  if (!process.env.MONGODB_URI) throw Error("Missing MONGODB_URI");
  db = await mongoose.createConnection(process.env.MONGODB_URI, {
    dbName: process.env.MONGO_DATABASE || "prescripto",
    autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000,
  }).asPromise();
  const rows = {};
  for (const [model, [collection]] of Object.entries(collections)) {
    rows[model] = (await db.db.collection(collection).find().toArray()).map(doc => transform(model, doc));
    console.log(model, rows[model].length);
  }
  if (!rows.user.length) throw Error("No users in source. Check MONGO_DATABASE.");
  validate(rows);
  if (!apply) {
    console.log("Source checks passed. Dry run only. No database writes.");
  } else {
    if (!process.env.DATABASE_URL) throw Error("Missing DATABASE_URL");
    pg = (await import("./client.js")).default;
    await pg.$transaction(async tx => {
      for (const model of Object.keys(rows)) {
        if (await tx[model].count()) throw Error("Target is not empty");
      }
      for (const [model, records] of Object.entries(rows)) {
        for (let i = 0; i < records.length; i += 250) {
          await tx[model].createMany({ data: records.slice(i, i + 250) });
        }
        if (await tx[model].count() !== records.length) throw Error("Count mismatch");
      }
    }, { isolationLevel: "Serializable", timeout: 120000 });
    console.log("Import committed. Source unchanged.");
  }
} catch (error) {
  console.error("Import stopped.", /^(Missing |No users|Duplicate |Target is|Count mismatch)/.test(error.message) ? error.message : error.code || error.name);
  process.exitCode = 1;
} finally {
  await db?.close();
  await pg?.$disconnect();
}
