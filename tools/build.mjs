#!/usr/bin/env node
// Packages addon/ into dist/archive_this-<version>-tb.xpi. No dependencies: writes a plain (stored + deflated) zip.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, renameSync } from "node:fs";
import { join, relative, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync, crc32 } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "addon");
const { version } = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const DOS_DATE = 0x00210000; // 1980-01-01 00:00, fixed so that builds are reproducible
const files = [], central = [];
let offset = 0;
for (const path of walk(src)) {
  const name = Buffer.from(relative(src, path).split(sep).join("/"));
  const data = readFileSync(path);
  const deflated = deflateRawSync(data, { level: 9 });
  const useDeflate = deflated.length < data.length;
  const body = useDeflate ? deflated : data;
  const crc = crc32(data);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x0800, 6);
  header.writeUInt16LE(useDeflate ? 8 : 0, 8); header.writeUInt32LE(DOS_DATE, 10); header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(body.length, 18); header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(name.length, 26); header.writeUInt16LE(0, 28);
  files.push(header, name, body);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
  c.writeUInt16LE(useDeflate ? 8 : 0, 10); c.writeUInt32LE(DOS_DATE, 12); c.writeUInt32LE(crc, 16);
  c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28);
  c.writeUInt32LE(offset, 42);
  central.push(c, name);
  offset += header.length + name.length + body.length;
}
const centralBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);

mkdirSync(join(root, "dist"), { recursive: true });
const out = join(root, "dist", `archive_this-${version}-tb.xpi`);
// Replace the file in one step: a Thunderbird that has the old one open (tests) can crash if it is overwritten.
const temp = `${out}.${process.pid}`;
writeFileSync(temp, Buffer.concat([...files, centralBuf, end]));
renameSync(temp, out);
console.log(out);
