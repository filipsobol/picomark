import { expected } from './html-markdown-expected.ts';
import type { HtmlToMarkdownOptions } from '@picomark/node/html';

// HTML shaped like what rich-text editors save (CKEditor 5, TipTap, Google Docs), for the round trip that an editor
// makes when it opens Markdown as HTML and saves it again.
const EDITOR_HTML: Record<string, string> = {
	'editor link URLs':
		'<p><a href="/a b">space</a> <a href="/a(b)">paren</a> <a href="/a?x=1&amp;y=2">amp</a> <a href="https://e.com/%E2%82%AC">pct</a> <a href="https://e.com/€">euro</a> <a href="https://e.com/€">https://e.com/€</a></p>',
	'editor image URLs':
		'<p><img src="/a b.png" alt="sp"> <img src="/a(1).png" alt="par"> <img src="/€.png" alt="eu"></p>',
	'editor anchors': '<p><a href="#top">top</a> <a name="anchor">named</a> <a>no href</a></p>',
	'editor hidden content':
		'<p>a</p><div class="page-break" style="page-break-after:always;"><span style="display:none;">&nbsp;</span></div><p hidden>h</p><p>b</p>',
	'editor list blocks':
		'<ol><li>Step<pre><code>npm i</code></pre></li><li>Quote<blockquote><p>q</p></blockquote></li><li><p>p1</p><p>p2</p></li></ol>',
	'editor to-do list':
		'<ul class="todo-list"><li><label class="todo-list__label"><input type="checkbox" disabled="disabled" checked="checked"><span class="todo-list__label__description">Done</span></label></li><li><label class="todo-list__label"><input type="checkbox" disabled="disabled"><span class="todo-list__label__description">Open</span></label></li></ul>',
	'editor task list':
		'<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked="checked"><span></span></label><div><p>Done</p></div></li></ul>',
	'editor code languages':
		'<pre><code class="lang-py">py</code></pre><pre class="language-rust"><code>rs</code></pre><pre lang="go"><code>go</code></pre>',
	'editor table cells':
		'<figure class="table"><table><tbody><tr><td style="text-align:center;"><p>p1</p><p>p2</p></td><td><ul><li>a</li><li>b</li></ul></td></tr><tr><td><pre>x\n  y</pre></td><td>a <input type="password"> b</td></tr></tbody></table></figure>',
	'editor nested table':
		'<table><tr><th>outer</th></tr><tr><td><table><tr><td>inner <a href="/x">link</a> <img src="/i.png" alt="i"></td></tr></table></td></tr></table>',
	'editor form fields':
		'<p><input type="text" value="val"> <input type="password" value="pw"> <select><option>A</option><option selected>B</option></select> <textarea>t  a</textarea></p>',
	'editor Google Docs spans':
		'<p><span style="font-weight:700">b</span> <span style="font-style:italic">i</span> <span style="text-decoration:line-through">s</span></p>',
};

/** HTML for the round trip: the HTML → Markdown cases, the bench fixtures as HTML and the editor HTML above. */
export const roundTripCases: [name: string, html: string, options?: HtmlToMarkdownOptions][] = [
	...expected.cases.map((example): [string, string, HtmlToMarkdownOptions?] => [
		example.name,
		example.html,
		example.options,
	]),
	...Object.entries(expected.fixtures).map(([name, { html }]): [string, string] => ['bench fixture ' + name, html]),
	...Object.entries(EDITOR_HTML),
];

/** Cases whose Markdown still changes on the second round trip. */
export const unstableRoundTrips: Set<string> = new Set([
	// The list that the writer puts around list items outside a list is tight, though one of them has two paragraphs.
	'list items outside lists',
]);
