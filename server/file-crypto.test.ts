import assert from "node:assert/strict";
import { test } from "node:test";
import { decryptFile, encryptFile, fileKeys } from "./file-crypto";

const photo = Buffer.from("\x89PNG pretend picture bytes with a face in them", "latin1");

test("files are encrypted with a fresh nonce and read back only with the same owner and id", () => {
  const keys = fileKeys({ SESSION_SECRET: "session-secret-for-tests" });
  assert.equal(keys.length, 1);
  const first = encryptFile(photo, "user-1:file-1", keys);
  const second = encryptFile(photo, "user-1:file-1", keys);
  assert.notEqual(first.data, second.data, "the same file never encrypts the same way twice");
  assert.ok(!Buffer.from(first.data, "base64").includes(photo), "the stored copy does not contain the file");
  assert.ok(!Buffer.from(first.data, "base64").includes(Buffer.from("face")));
  assert.equal(first.keyId, keys[0].id);
  assert.ok(decryptFile(first.data, first.keyId, "user-1:file-1", keys).equals(photo));

  assert.throws(() => decryptFile(first.data, first.keyId, "user-2:file-1", keys), "moved to another account");
  assert.throws(() => decryptFile(first.data, first.keyId, "user-1:file-2", keys), "moved to another row");
  const tampered = Buffer.from(first.data, "base64");
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptFile(tampered.toString("base64"), first.keyId, "user-1:file-1", keys), "changed in the database");
  assert.throws(() => decryptFile(first.data.slice(0, 20), first.keyId, "user-1:file-1", keys), "cut short");
  assert.throws(() => decryptFile(first.data, "unknown", "user-1:file-1", keys), /Unknown file key/);
  assert.throws(() => decryptFile(first.data, first.keyId, "user-1:file-1", fileKeys({ SESSION_SECRET: "a different secret" })));
});

test("adding FILE_ENCRYPTION_KEY later keeps older files readable and uses the new key for new ones", () => {
  const before = fileKeys({ SESSION_SECRET: "session-secret-for-tests" });
  const old = encryptFile(photo, "u:old", before);
  const after = fileKeys({ FILE_ENCRYPTION_KEY: "a dedicated file key", SESSION_SECRET: "session-secret-for-tests" });
  assert.equal(after.length, 2);
  assert.equal(after[1].id, before[0].id, "the same secret gives the same key");
  assert.ok(decryptFile(old.data, old.keyId, "u:old", after).equals(photo));
  const fresh = encryptFile(photo, "u:new", after);
  assert.equal(fresh.keyId, after[0].id);
  assert.notEqual(fresh.keyId, old.keyId);
  assert.ok(decryptFile(fresh.data, fresh.keyId, "u:new", after).equals(photo));
});

test("with no secret configured there is no key and nothing is stored unencrypted", () => {
  assert.deepEqual(fileKeys({}), []);
  assert.throws(() => encryptFile(photo, "u:f", []), /not configured/);
});
