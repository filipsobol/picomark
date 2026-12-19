// Prepares a release for the tag in $GITHUB_REF_NAME, such as `v0.2.0` or `v0.2.0-beta.0`: checks the npm version, that
// every published package has that version, writes that version's section of docs/changelog.md to the file given as the
// first argument, and prints the package folders in publish order, dependencies first.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const tag = process.env.GITHUB_REF_NAME ?? '';
const version = tag.slice(1);

// A prerelease's name becomes its npm dist-tag, which can't be a number.
if (!/^v\d+\.\d+\.\d+(-[a-z]+\.\d+)?$/.test(tag)) {
	throw new Error(`Not a release tag: ${tag}`);
}

// Trusted publishing needs npm 11.5.1 or later. The publish job uses the same Node version, and so the same npm.
const [major, minor, patch] = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim().split('.').map(Number);

if (major < 11 || (major === 11 && (minor < 5 || (minor === 5 && patch < 1)))) {
	throw new Error(`npm ${major}.${minor}.${patch} is older than 11.5.1`);
}

const packages = readdirSync('packages')
	.map((name) => ({
		dir: `packages/${name}`,
		json: JSON.parse(readFileSync(`packages/${name}/package.json`, 'utf8')),
	}))
	.filter(({ json }) => json.name !== '@picomark/tests');

for (const { json } of packages) {
	if (json.private) {
		throw new Error(`${json.name} is private`);
	}

	if (json.version !== version) {
		throw new Error(`${json.name} is ${json.version}, not ${version}`);
	}
}

const changelog = readFileSync('docs/changelog.md', 'utf8');
const section = changelog.split(/^## /m).find((part) => part.startsWith(version + '\n'));
const notes = section?.slice(version.length).trim();

if (!notes) {
	throw new Error(`docs/changelog.md has no notes under "## ${version}"`);
}

if (!existsSync(`docs/public/releases/${version}.js`)) {
	throw new Error(`The playground has no ${version}. Run \`pnpm --filter picomark-docs add-release\``);
}

writeFileSync(process.argv[2], notes + '\n');

const names = new Set(packages.map(({ json }) => json.name));
const order = [];
const done = new Set();

while (order.length < packages.length) {
	const ready = packages.filter(
		({ json }) =>
			!done.has(json.name) &&
			Object.keys(json.dependencies ?? {}).every((dep) => !names.has(dep) || done.has(dep)),
	);

	if (ready.length === 0) {
		throw new Error('The packages depend on each other in a cycle');
	}

	for (const { dir, json } of ready) {
		order.push(dir);
		done.add(json.name);
	}
}

console.log(order.join('\n'));
