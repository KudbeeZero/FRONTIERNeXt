const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frontier-debug-"));
console.log("dir:", dir);

const proc = spawn("node", ["-e", `
const { TransactionalStorageBackend } = require("${process.cwd()}\\FRONTIER_AUDIT_OUTPUT\\SECURE_HARNESS\\engine\\storage");
const b = new TransactionalStorageBackend("${dir}");
const c = b.collection("accounts");
c.insert("acct-1", { id: "acct-1", balance: 5000, owner: "alice" });
console.log("WRITTEN");
process.exit(0);
`]);

let out = "";
proc.stdout.on("data", (d) => { out += d.toString(); });
proc.stderr.on("data", (d) => { console.log("STDERR:", d.toString()); });
proc.on("close", () => {
  console.log("OUTPUT:", JSON.stringify(out));
  const entries = fs.readdirSync(dir);
  for (const e of entries) fs.unlinkSync(path.join(dir, e));
  fs.rmdirSync(dir);
});
