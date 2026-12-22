// Builds the Android APK with Gradle and copies it to dist/android/<name>-<version>-<abi>.apk.
// Usage: node scripts/android-build.js debug|release
// Finds the JDK and SDK when JAVA_HOME / ANDROID_HOME are not set (Android Studio's defaults).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const android = path.join(root, 'android');
const type = process.argv[2] === 'release' ? 'release' : 'debug';
const pkg = require(path.join(root, 'package.json'));

const first = (...dirs) => dirs.find((d) => d && fs.existsSync(d));
// Capacitor's Gradle needs JDK 21 (Android Studio's bundled JDK can be newer than Gradle supports).
const jdk21 = (parent) => {
  try {
    const name = fs.readdirSync(parent).filter((n) => /^jdk-?21/.test(n)).sort().pop();
    return name && path.join(parent, name);
  } catch {
    return null;
  }
};
// JAVA_HOME counts when it is one, or when nothing else is found.
const is21 = (dir) => {
  try {
    return /JAVA_VERSION="21\b/.test(fs.readFileSync(path.join(dir, 'release'), 'utf8'));
  } catch {
    return false;
  }
};
const javaHome = first(is21(process.env.JAVA_HOME || '') && process.env.JAVA_HOME, jdk21('C:\\Program Files\\Microsoft'), jdk21('C:\\Program Files\\Eclipse Adoptium'), 'C:\\Program Files\\Android\\Android Studio\\jbr', '/Applications/Android Studio.app/Contents/jbr/Contents/Home', process.env.JAVA_HOME);
const sdk = first(process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'), path.join(process.env.HOME || '', 'Library', 'Android', 'sdk'));
if (!javaHome || !sdk) {
  console.error(`Missing ${!javaHome ? 'a JDK (install Android Studio or set JAVA_HOME)' : 'the Android SDK (set ANDROID_HOME)'}.`);
  process.exit(1);
}
fs.writeFileSync(path.join(android, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\')}\n`);

if (type === 'release' && !fs.existsSync(path.join(root, 'keystore.properties'))) {
  console.error('keystore.properties is missing: release APKs must be signed with the release keystore (see ANDROID.md).');
  process.exit(1);
}

// versionName from package.json; versionCode goes up by one on every build (Android only installs
// an update with a higher code). The counter is kept in android/version-code.txt.
const counter = path.join(android, 'version-code.txt');
const code = (Number(fs.existsSync(counter) ? fs.readFileSync(counter, 'utf8') : 0) || 0) + 1;
fs.writeFileSync(counter, `${code}\n`);

const gradlew = path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const task = type === 'release' ? 'assembleRelease' : 'assembleDebug';
// gradlew.bat needs a shell on Windows; the quotes keep paths with spaces in one piece.
execFileSync(`"${gradlew}"`, [task, `-PvsVersionCode=${code}`, `-PvsVersionName=${pkg.version}`, '--console=plain'], {
  cwd: android,
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, JAVA_HOME: javaHome },
});
console.log(`version ${pkg.version} (code ${code})`);

// Release: every APK (per-ABI splits and the universal one). Debug: the universal one is enough.
const outDir = path.join(android, 'app', 'build', 'outputs', 'apk', type);
const dist = path.join(root, 'dist', 'android');
fs.mkdirSync(dist, { recursive: true });
for (const name of fs.readdirSync(outDir).filter((n) => n.endsWith('.apk') && (type === 'release' || n.includes('universal')))) {
  const abi = name.replace(/^app-|\.apk$/g, '').replace(new RegExp(`-?${type}`), '').replace(/-unsigned$/, '') || 'universal';
  const target = path.join(dist, `media-saver-${pkg.version}-${abi}-${type}.apk`);
  fs.copyFileSync(path.join(outDir, name), target);
  console.log(`-> ${path.relative(root, target)}`);
}
