import test from "node:test";
import assert from "node:assert/strict";
import { APP_NAME, currentFolderName } from "../src/appName.js";

test("folders under an old app name get the new one, others are left alone", () => {
  assert.equal(currentFolderName("UPSC 2027 Command Center - Class Notes"), `${APP_NAME} - Class Notes`);
  assert.equal(currentFolderName("Triveni - Tech Learning Notes"), `${APP_NAME} - Tech Learning Notes`);
  assert.equal(currentFolderName(`${APP_NAME} - NCERT`), `${APP_NAME} - NCERT`);
  assert.equal(currentFolderName("My own folder"), "My own folder");
});
