import "dotenv/config";
import pg from "../prisma/client.js";

export { pg };
export function asDocument(row) {
  if (!row) return null;
  const { id, ...fields } = row;
  return { ...fields, _id: id };
}

export default async function connectDB() {
  if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL in backend/.env");
  await pg.user.count();
  console.log("PostgreSQL connected");
}
