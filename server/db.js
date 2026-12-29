import mysql from "mysql2/promise";
import { schemaStatements } from "./schema.js";

export const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || "127.0.0.1",
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || "root",
  password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE || "shopmanager",
  waitForConnections: true,
  connectionLimit: 10,
  timezone: "Z",
  dateStrings: true,
  decimalNumbers: true,
});

export async function initializeDatabase() {
  for (const statement of schemaStatements) {
    await pool.query(statement);
  }
  for (const table of ["shops", "customers", "staff"]) {
    const [columns] = await pool.execute(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'pin_code'",
      [table],
    );
    if (!columns.length) {
      await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN pin_code VARCHAR(6) NOT NULL DEFAULT ''`);
    }
  }
}
