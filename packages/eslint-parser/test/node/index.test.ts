import markdown from '@eslint/markdown';
import { ESLint } from 'eslint';
import { defineConfig } from 'eslint/config';
import { expect, test } from 'vitest';
import { parser, withPicomark } from '../../src/index.ts';
import type { ParserOptions } from '../../src/index.ts';
import type { Linter } from 'eslint';

type Mode = ParserOptions['mode'];
type ParseArguments = Parameters<typeof markdown.languages.gfm.parse>;

const picomark = withPicomark(markdown);

function parse(plugin: typeof markdown, text: string, { mode, ...languageOptions }: ParserOptions): unknown {
	const file = { body: text, path: 'a.md', physicalPath: 'a.md', bom: false };
	const result = plugin.languages[mode].parse(file, { languageOptions } as ParseArguments[1]);

	// Without fields that are `undefined`, and without `data`, which is only for rendering math as HTML.
	return JSON.parse(JSON.stringify(result, (key, value) => (key === 'data' ? undefined : value)));
}

async function lint(plugin: typeof markdown, text: string, config: Linter.Config = {}): Promise<Linter.LintMessage[]> {
	const eslint = new ESLint({
		overrideConfigFile: true,
		overrideConfig: defineConfig([
			{
				files: ['**/*.md'],
				plugins: { markdown: plugin },
				extends: ['markdown/recommended'],
				language: 'markdown/gfm',
				...config,
			},
		]),
	});
	const [{ messages }] = await eslint.lintText(text, { filePath: 'a.md' });

	return messages;
}

const DOCUMENT = `# A *b* \`c\`

> one
> two ![d
> e](/u "f")

- [x] g ~~h~~
- \`\`\`js
  i

  j
  \`\`\`

    k
    l

~~~
\`\`\`
~~~

<div>
m
</div>

| n |
| - |
| https://example.com |

[o
p]: /q
`;

test.each<[string, string, ParserOptions]>([
	['CommonMark', DOCUMENT, { mode: 'commonmark' }],
	['GFM', DOCUMENT, { mode: 'gfm' }],
	['YAML', '---\na: 1\nb: 2\n---\n\n# A\n', { mode: 'gfm', frontmatter: 'yaml' }],
	['TOML', '+++\na = 1\nb = 2\n+++\n\n# A\n', { mode: 'gfm', frontmatter: 'toml' }],
	['JSON', '---\n{\n"a": 1\n}\n---\n\n# A\n', { mode: 'gfm', frontmatter: 'json' }],
	['TOML with YAML on', '+++\na = 1\n+++\n', { mode: 'gfm', frontmatter: 'yaml' }],
	['YAML with TOML on', '---\na: 1\n---\n', { mode: 'gfm', frontmatter: 'toml' }],
	['YAML with frontmatter off', '---\na: 1\n---\n', { mode: 'gfm', frontmatter: false }],
	['math', 'a $b$\n\n$$\nc\nd\n$$\n', { mode: 'gfm', math: true }],
	['math with math off', 'a $b$\n\n$$\nc\nd\n$$\n', { mode: 'gfm' }],
])('the tree is the same as from the original parser, with any line endings: %s', (_, text, options) => {
	let line = 0;

	for (const source of [
		text,
		text.replaceAll('\n', '\r\n'),
		text.replaceAll('\n', '\r'),
		text.replaceAll('\n', () => (line++ % 2 ? '\n' : '\r\n')),
	]) {
		expect(parse(picomark, source, options)).toEqual(parse(markdown, source, options));
	}
});

test.each<Mode>(['commonmark', 'gfm'])('lints with picomark in %s mode', async (mode) => {
	const text =
		'---\ntitle: a\n---\n\n# A\r\n\r\n### B\r\n\r\n[c][d]\r\n\r\n```\r\ne\r\n```\r\n\r\n| f |\n| - |\n| g | h |\n';
	const config: Linter.Config = { language: `markdown/${mode}`, languageOptions: { frontmatter: 'yaml' } };
	const messages = await lint(picomark, text, config);

	expect(messages.length).toBeGreaterThan(2);
	expect(messages).toEqual(await lint(markdown, text, config));
});

test('known difference: a reference link with a blank label', async () => {
	const rules = async (plugin: typeof markdown) =>
		(await lint(plugin, '# A\n\n[foo][ ]\n\n[foo]: /u\n')).map(({ ruleId, message }) => [ruleId, message]);

	expect(await rules(markdown)).toEqual([
		['markdown/no-invalid-label-refs', "Label reference 'foo' is invalid due to white space between [ and ]."],
		['markdown/no-unused-definitions', 'Unexpected unused definition `foo` (label: `foo`) found.'],
	]);
	expect(await rules(picomark)).toEqual([['markdown/no-missing-label-refs', "Label reference '' not found."]]);
});

test('known difference: an escaped pipe in a bare URL in a table', async () => {
	const text = '# A\n\n| b |\n| - |\n| www.example.com/a\\|b |\n| https://example.com/a\\|b |\n';
	const config: Linter.Config = { rules: { 'markdown/no-bare-urls': 'error' } };

	expect(await lint(markdown, text, config)).toHaveLength(2);
	expect(await lint(picomark, text, config)).toEqual([]);
});

test('the processor still finds code blocks', async () => {
	const eslint = new ESLint({
		overrideConfigFile: true,
		overrideConfig: defineConfig([
			{ plugins: { markdown: picomark }, extends: ['markdown/processor'] },
			{ files: ['**/*.js'], rules: { 'no-var': 'error' } },
		]),
	});
	const [{ messages }] = await eslint.lintText('```js\nvar a = 1;\n```\n', { filePath: 'a.md' });

	expect(messages.map(({ ruleId, line }) => [ruleId, line])).toEqual([['no-var', 2]]);
});

test("ESLint's cache sees that the parser changed, and the original plugin stays the same", () => {
	expect(picomark.meta.version).toBe(`${markdown.meta.version}+picomark.${parser.meta.version}`);
	expect(markdown.languages.gfm.parse).not.toBe(picomark.languages.gfm.parse);
	expect(markdown.configs.recommended[0].plugins).toEqual({ markdown });
});

test('returns the same copy each time, as ESLint rejects different plugins with the same name', () => {
	expect(withPicomark(markdown)).toBe(picomark);
});

test('all configs use the copy, and keep other plugins', () => {
	const other = {};
	const strict = [{ plugins: { markdown, other } }, { rules: {} }];
	const plugin = { ...markdown, configs: { ...markdown.configs, strict } };
	const copy = withPicomark(plugin) as typeof plugin;

	expect(copy.configs.strict[0].plugins?.markdown).toBe(copy);
	expect(copy.configs.strict[0].plugins?.other).toBe(other);
	expect(copy.configs.strict[1]).toBe(strict[1]);
	expect(copy.configs.recommended[0].plugins).toHaveProperty('markdown', copy);
	expect(copy.configs['recommended-legacy']).toBe(markdown.configs['recommended-legacy']);
});
