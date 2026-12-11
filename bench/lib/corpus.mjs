// The benchmark corpora, cached in a git-ignored folder; nothing from them is committed.
// - `node`: Markdown docs from a repository, pinned to a commit. `ensureCorpus` makes a shallow, blobless, sparse clone:
//   the commit's tree listings, the root .gitattributes and .gitignore that git reads at checkout, and the Markdown
//   files in the docs folder. git's object hashes cover the content, so checking the commit and a clean work tree is
//   enough.
// - `npm-readmes`: held out, never used to tune picomark. One README per package at a pinned version, downloaded from
//   jsDelivr and checked against our sha256 of the file.
// `node bench/lib/corpus.mjs` downloads the missing corpora and prints their sizes.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE = fileURLToPath(new URL('../../scratch/corpus-cache/', import.meta.url));
// A stalled download would otherwise hang the run while it holds the bench lock.
const TIMEOUT_MS = 120_000;

const SOURCES = {
	node: {
		repo: 'https://github.com/nodejs/node.git',
		// Tag v24.11.1.
		commit: '18aefb2d2b36938316d27b5cb53089e97632f0c3',
		path: 'doc/api',
	},
};

const READMES = join(CACHE, 'npm-readmes');
const README_URL = 'https://cdn.jsdelivr.net/npm/';
// A generic client name, so requests carry no personal details.
const USER_AGENT = 'markdown-benchmark-corpus';
// Each package's README at its jsDelivr path (`name@version/file`), with our sha256 of the file.
const NPM_READMES = {
	'mssql@12.8.4/README.md': '62ae10c17662d820328426101ee0521ca9d1ef95648b8d1d5d172d884482b508',
	'axios@1.22.0/README.md': 'ec8d45c54708d1fd9e77194800a8096136db12f6604a36328c46f3e6399ae4d2',
	'aws-cdk@2.1149.0/README.md': '69b171e23c7627e0a53d344945582a0bdff789a99443cbec1e716a0e6d0a0b52',
	'webpack@5.113.0/README.md': '20a8a59a8794658f8485ff05bc040a1437dc52e02e14e8c647f3cdb235ed2a13',
	'ioredis@6.1.1/README.md': '7c458796bae9aa9ea9b57bd082c9d7a57fe791c731ede45b8a47b01a53701963',
	'ky@2.2.0/readme.md': 'ae9b82f36fd7031f259c7e7c66aaccc9ca18289d3bcd1f3e63aa0fa93dc9ba2d',
	'flexsearch@0.8.212/README.md': '6873ae10fc8b1750387932d1aff025814ff85e0884a183ce48309b93da7507d8',
	'yup@1.7.1/README.md': '6c924b193e27c5bb7e1ce899620c360d4577cf08c8e4491cb663c8a6954f2ef7',
	'nock@15.0.7/README.md': '90cb7f6df53a52d86d85add8445d8d5397d5077a68fedf9e8d87c4cdca995c22',
	'node-forge@1.4.4/README.md': '0a3c97eda62bfb0e9afa006523ab9843278cebf7585e32a41788f6b8528effa6',
	'class-validator@0.15.1/README.md': 'e4b030c1a0d31c096fcbaf6867d4e6272d67b63b65d37a5d34cff815d461c920',
	'simple-git@4.2.1/readme.md': '31a5dfef83c46012c3c2a176264ecc25faa3fe9bf42e6b74925954e8c30899f4',
	'express-session@1.19.0/README.md': 'ae181fb8f50bd4806b6469e3d567997a3d9b55d369b963f3f3ea3e705c8209a0',
	'lint-staged@17.7.0/README.md': '98a7a43c9f5bc9bbddede6cb931b647c747d598b0157dbd7615d913bf3f67201',
	'validator@13.15.35/README.md': '13a1d47b495aeec2300faf156c0cb34c14fdf38e3844780c46d229155c40ab32',
	'mqtt@5.17.0/README.md': 'bfbfbcb83f3476014d3da5554ccb7be51e648a8c01bce7053b588efdb7581935',
	'plop@4.0.5/README.md': '4869e2641f8577d1dd5633158b1a5cec1b143621b24c08a43bd0da74a25ccca1',
	'nodemon@3.1.14/README.md': 'e1c7e9edee7b87067013aa4fbd32ef81ded5d0c95fcd9a43534dd8b5f3aa5f20',
	'pg-promise@12.9.0/README.md': '50efc3f8d88761ec86954e1920aa74a42da243d4f816439ddb351698297a4c77',
	'winston@3.19.0/README.md': 'a4ef15f922645357d279763a1d0d3b5bd13a90d2d0b0e2d90f86642e817aa239',
	'undici@8.14.1/README.md': '66f5698dd6849f09031fc361f922109d3e5ec524a258d0eb140dd27a320e0fdf',
	'hls.js@1.7.4/README.md': '32bdcf820f23cf6b95ac300947cc0fe0eeef48bc7620ffa161705ee9fe88489d',
	'eslint-plugin-jsdoc@65.7.4/README.md': '764800868ae443676315ac07ba6ae9006aab05ca1e948266448c47ff542518bd',
	'openai@7.71.0/README.md': '3af5982a5972b15c3ceb0bc8458062a84a713a716d70f293a208a4ab9efcbd9e',
	'serverless@4.48.0/README.md': 'c21c7ee5af26f04c7f9d2c70b6c949eaa262106d5617eee0c9af3b80f553acdb',
	'p-queue@10.0.0/readme.md': 'da4c31fd3a51c874e450ba734ad91852c54100ec47d41aa9f8efea9d43dbcc24',
	'eslint-plugin-import@2.32.0/README.md': '371357521dbb44674bb435ff9a0999a9b7298e0f3d12b1a599f9b7be6c9c9388',
	'electron-store@12.0.0/readme.md': 'ca0dcd22e301be446f0537ef868e7ef785612681b6bd8daf0f4fc0c63edefb22',
	'immutable@5.2.1/README.md': '410136fce484c79df74350e9571f2e8eb6a2f68c5a9790dcd8ed7fc745abdb3f',
	'sortablejs@1.15.7/README.md': 'b0d2c14ae4cf5a34d603741ebf3b1d3c90ca16730f06ecfd6e8201a068c2fa93',
	'shelljs@0.10.0/README.md': '6013fe221e793f3988e643ba4fdbc8c4eb76b10b66680736ca32c65c94aa233a',
	'stripe@23.2.0/README.md': 'c84db64901e40ce8c98f2ee90c3e972e682caa3c5bcb61f67578a657f497cc51',
	'dotenv@18.0.10/README.md': '8b86bfacf772764a46e6010bb76b327a2d204d32e7b7e567447b5fdf051652ae',
	'webpack-dev-server@6.2.0/README.md': '4a1b60c3765a989bfccd3d0040021277034b004192a4f10821d7aeae6ee1d948',
	'fast-glob@3.3.3/README.md': '79f0f5030295ab4e5d75e02b502741d9cd4f3ff0a66c0fb8b55f3258f007965c',
	'http-proxy-middleware@4.2.2/README.md': 'f12552d07f1bedf56df981978bb8ebf66e24f621c90d5e161e87a212000ecba1',
	'conf@16.0.0/readme.md': '7d4f6196df174f36c46bc84dac2afc0a4f6f4c14c76e57507d690dc922700595',
	'commitizen@6.0.0/README.md': 'cc5d7b0fefb956d5019c5dd7e4dffc1be6cbe19bcef487d5816ef07c224e6c5d',
	'firebase-tools@15.38.1/README.md': '2702e73f9efe5d5ad6b4b972b9321f6bef86f2aee4a4e614f41fa4c3944cb55b',
	'inquirer@15.0.0/README.md': '9d81278cdaf8874f631c91d5200374c7c5af7d34272c6e4121dc0cec5af7dc16',
	'body-parser@2.4.0/README.md': '20ca777cfb639c3d25705a0fb5d96c18c9be7158842adb4a6e69d6952335742f',
	'figlet@1.13.0/README.md': 'd064dece97e863ec2715083276a3e1623094f7c617170fa3b8de09da6a50c307',
	'helmet@8.3.0/README.md': 'd92281069999e5fbb08dae2be6b687aa0c0617959957bebe4017a9eb0a520930',
	'got@16.2.0/readme.md': '7081389ece23c85b4dbc419573bdf3cc5ebfb87f7e599fe96e240666c915f16a',
	'convict@6.2.5/README.md': '443ee89629a1edca02801bf888c76233d99534c221f648ece35b09e6fd482f59',
	'release-it@21.2.0/README.md': '296b946c74e4f9bd6fcc55bc6a0931400d35977935d156c29d54d6efaff15a7b',
	'mongodb@7.10.0/README.md': '07aee6238e7207d01e7cd5893e6ab5bdafe482cefc5f2ea103f9fa31585a102b',
	'zustand@5.1.0/README.md': '3a53f23dae9f33f7b951cfc6eac1dbdb7def9c722d8f32a70d85190f47d11d5b',
	'jsonwebtoken@9.0.3/README.md': 'e57a769be325a07c979fe3126800dc919d13e58b87c5652aacc1d0479c7aaaca',
	'bcrypt@6.0.0/README.md': '01991dbef142ef8a8ab702c37d52af03f2a0056af87694cb33c61ce9c53550d6',
	'socket.io@4.8.4/Readme.md': '3c1cfdfc5537276c4c5a5d31bc35e86b1707e50b87eecbbf8040f897c5327763',
	'koa@3.3.0/Readme.md': 'fe1557fb00b87d4c1ccf3af31d4b58c52c05bfb3384658ab2a17615b372738c1',
	'xstate@5.33.5/README.md': 'a4a39131a8e295d688714ff40dae26816676d48e9dd7fa1d0dcbd598787c910f',
	'@nestjs/core@12.6.3/Readme.md': 'a27e34d6342d31a1eaa94a1a686fedde6392bde5b57fe1482dddeb98ea0d3c4d',
	'lottie-web@5.13.0/README.md': 'c65c2b4ebb100e75b9145d1822019cc5d1d9679a2646b84db266a8719d7696f9',
	'pino-http@11.0.0/README.md': 'd7be28dea9c288473b93ed08660a2047a8e2c363ad34e9bfe5a294e4d607fb34',
	'uuid@14.0.3/README.md': '7916cc8c955d5a11f806e0550b2591cb8198717d6c9ad948f33ed4098dff326d',
	'fastify@5.12.8/README.md': '417c8e9d14534c9163cc2f912f4fa4ed0f2b91ede6fc083b8cab36de018981ef',
	'multer@2.5.0/README.md': '51cfad04baafb3963e3b856ee6ac5c06081de0422e531c24ab3285ddc56aa5d8',
	'ejs@7.0.2/README.md': '6f2f6a7012912a2b0fc9beb054a9a3bc9ee2ea07fdbff444e6683877238cbe5e',
	'semantic-release@26.0.2/README.md': 'a9efd58fa2f438bc3c2f49894ef3d4c0c270b207d1a875e30d01b950c300a1bc',
	'twilio@6.4.0/README.md': '13207e1ee0408696c472fc4a5eb3607f2a2d46231fc18fc5403e6d97923f9bdd',
	'preact@11.3.0/README.md': '8be4fc1cf9a5a072332248bd24134a0637d461f9ad83e896e847226a6c4a85c7',
	'@supabase/supabase-js@2.120.0/README.md': 'f0c8904948c4f770eecbd65a3af4c95066d3eb0890df71c97782071a097c1378',
	'jsonschema@1.5.0/README.md': '5215a523d0d524ca22508ee30897e98a26e5881fcc507bf43afa2ef5cc0cf3a1',
	'redis@6.4.0/README.md': '3ab55407b9fd8a208086e9452ded37a0d6913f36990db99067b0ee60b11a42ee',
	'concurrently@10.1.0/README.md': '58f03c20550d70dc5068978a8706d524af3d3163af94989306eb0d357b138742',
	'mongoose@9.13.2/README.md': '17ce2967f69f808fd15bc7b0b01b1848498fc134c78931e9eb64c16b5e65e0bb',
	'kysely@0.29.9/README.md': '4282ea55accd663a64170fa7af2d75a0ff4efdbb40754c407c7c1d8d39a58be5',
	'supertest@7.3.2/README.md': 'ee5e8a27d7e70641d35d7514fd6d4a1a52642a1f2b7f7fdf0c901b00781e8061',
	'chokidar@6.0.0/README.md': '5ff4f1ebc7dcf0917ab1b31253e0952cc7429c0a9033dfd556e6807581d184c7',
	'cron@4.4.2/README.md': 'aa5738db88b4105019d97aa9d8725691763345c46f88a38cbfe530f2b59eb7bd',
	'mobx@7.1.8/README.md': 'cbddb0a632f827276c1ca1df92b29d49120bb27036f64a5ab0fcdfa8636d75f5',
	'amqplib@2.4.3/README.md': '065c6d79fa0561943768c67c35290d0b81e28b76aaaf5f3907c4663ee2c6e79e',
	'morgan@1.12.1/README.md': 'a7d8bc8575a55a72f0e3671724c97a2dd2a2f725f0c85a2b61f50b377bb1da02',
	'ora@10.0.0/readme.md': 'f393ccd81accb26ad4975aec2e1dec6ef3fd21e806c3fd7d50d563cd4ec34331',
	'form-data@4.0.6/README.md': 'be892a88fab4d3dbb3985ba5694ae77c1b9a0ceabcf7bbf330303e378788bb96',
	'jspdf@4.2.1/README.md': '21c1ec808b4056983555049b4d593beb81f8ce0ecfcd9d6a5db33c00fc8063f7',
	'bullmq@6.7.13/README.md': '31c007c79f58b9699d7861cca50ee05b5650d97ee90347a1a7bcffd8ec9305e6',
};

export const corpora = [...Object.keys(SOURCES), 'npm-readmes'];

// `@scope/name@1.0.0/README.md` is cached as `@scope+name@1.0.0.md`.
const readmeFile = (key) => join(READMES, `${key.slice(0, key.lastIndexOf('/')).replace('/', '+')}.md`);

const checkout = (name) => join(CACHE, `${name}-${SOURCES[name].commit}`);

function git(name, cwd, args) {
	try {
		return execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
			timeout: TIMEOUT_MS,
		});
	} catch (error) {
		throw new Error(
			`${SOURCES[name].repo}: git ${args.join(' ')} failed: ${error.stderr?.trim() || error.message}`,
			{
				cause: error,
			},
		);
	}
}

/** Paths of a corpus's Markdown files, sorted. Call `ensureCorpus` first. */
export function corpusPaths(name) {
	if (name === 'npm-readmes') {
		return Object.keys(NPM_READMES).map(readmeFile).sort();
	}

	const folder = join(checkout(name), SOURCES[name].path);

	return readdirSync(folder)
		.filter((file) => file.endsWith('.md'))
		.sort()
		.map((file) => join(folder, file));
}

// Downloads the missing READMEs, then checks every cached one against its pinned sha256.
async function ensureReadmes() {
	mkdirSync(READMES, { recursive: true });

	for (const [key, sha256] of Object.entries(NPM_READMES)) {
		const file = readmeFile(key);

		if (!existsSync(file)) {
			const response = await fetch(README_URL + key, {
				headers: { 'user-agent': USER_AGENT },
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});

			if (!response.ok) {
				throw new Error(`${README_URL}${key}: HTTP ${response.status}`);
			}

			writeFileSync(file, Buffer.from(await response.arrayBuffer()));
		}

		const actual = createHash('sha256').update(readFileSync(file)).digest('hex');

		if (actual !== sha256) {
			throw new Error(`${file}: sha256 ${actual}, not the pinned ${sha256}. Delete it to download again.`);
		}
	}
}

/**
 * Downloads a corpus if it's missing, then checks it: the pinned commit without local changes for a repository, the
 * pinned sha256 of every README for `npm-readmes`.
 */
export async function ensureCorpus(name) {
	if (name === 'npm-readmes') {
		return ensureReadmes();
	}

	const { repo, commit, path } = SOURCES[name];
	const target = checkout(name);

	if (!existsSync(target)) {
		// Clone next to the target and rename at the end, so an interrupted clone leaves nothing that looks complete.
		const partial = `${target}.partial`;

		rmSync(partial, { recursive: true, force: true });
		mkdirSync(CACHE, { recursive: true });
		git(name, CACHE, ['init', '--quiet', partial]);

		for (const args of [
			['remote', 'add', 'origin', repo],
			['sparse-checkout', 'set', '--no-cone', `/${path}/*.md`],
			['fetch', '--quiet', '--depth', '1', '--filter=blob:none', 'origin', commit],
			['checkout', '--quiet', 'FETCH_HEAD'],
		]) {
			git(name, partial, args);
		}

		renameSync(partial, target);
	}

	const head = git(name, target, ['rev-parse', 'HEAD']).trim();

	if (head !== commit) {
		throw new Error(`${target}: checked out ${head}, not the pinned ${commit}. Delete it to clone again.`);
	}

	if (git(name, target, ['status', '--porcelain'])) {
		throw new Error(`${target} has local changes. Delete it to clone again.`);
	}
}

if (import.meta.main) {
	for (const name of corpora) {
		await ensureCorpus(name);

		const paths = corpusPaths(name);
		const bytes = paths.reduce((sum, path) => sum + readFileSync(path).length, 0);

		let downloaded = '';

		if (SOURCES[name]) {
			const packs = join(checkout(name), '.git/objects/pack');
			const packBytes = readdirSync(packs)
				.filter((file) => file.endsWith('.pack'))
				.reduce((sum, file) => sum + statSync(join(packs, file)).size, 0);

			downloaded = `, ${(packBytes / 1e6).toFixed(2)} MB of git packs downloaded`;
		}

		console.log(`${name}: ${paths.length} files, ${(bytes / 1e6).toFixed(2)} MB${downloaded}`);
	}
}
