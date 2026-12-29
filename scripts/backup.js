import "dotenv/config";
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";

const database = process.env.MYSQL_DATABASE || "shopmanager";
if (!/^[A-Za-z0-9_]+$/.test(database)) {
  throw new Error("MYSQL_DATABASE must contain only letters, numbers, and underscores.");
}

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupDirectory = path.resolve("backups");
mkdirSync(backupDirectory, { recursive: true });
const outputPath = path.join(backupDirectory, `${database}-${timestamp}.sql`);
const output = createWriteStream(outputPath, { flags: "wx" });
const dump = spawn("mysqldump", [
  "--single-transaction",
  "--routines",
  "--host", process.env.MYSQL_HOST || "127.0.0.1",
  "--port", process.env.MYSQL_PORT || "3306",
  "--user", process.env.MYSQL_USER || "root",
  database,
], {
  env: { ...process.env, MYSQL_PWD: process.env.MYSQL_PASSWORD || "" },
  stdio: ["ignore", "pipe", "inherit"],
});

dump.stdout.pipe(output);
dump.on("error", (error) => {
  output.destroy();
  console.error("Could not run mysqldump. Install the MySQL client tools and retry.", error.message);
  process.exitCode = 1;
});
dump.on("close", (code) => {
  if (code !== 0) {
    output.destroy();
    console.error(`Database backup failed with exit code ${code}.`);
    process.exitCode = 1;
    return;
  }
  output.end(() => console.log(`Database backup written to ${path.relative(process.cwd(), outputPath)}`));
});
