// The one place the app's name lives in code (index.html repeats it for the
// browser tab). When renaming the app, add the previous name to OLD_APP_NAMES:
// that is how existing Google Drive folders are found and renamed.
export const APP_NAME = "Simply Sarvesh";
export const OLD_APP_NAMES = ["UPSC 2027 Command Center", "Triveni"];

// "Triveni - Class Notes" becomes "Simply Sarvesh - Class Notes"; any other
// name comes back unchanged.
export function currentFolderName(name) {
  const old = OLD_APP_NAMES.find(o => String(name).startsWith(`${o} - `));
  return old ? APP_NAME + name.slice(old.length) : name;
}
