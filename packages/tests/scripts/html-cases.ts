// Synthetic HTML → Markdown cases, one or a few hast-util-to-mdast handlers each. html-markdown-expected.ts writes them
// with rehype-remark's output to fixtures/html-markdown.json.
import type { HtmlToMarkdownOptions } from '@picomark/node/html';

export const synthetic: Record<string, string> = {
	headings: '<h1>One</h1><h2>Two <b>bold</b></h2><h3><br>Three<br></h3><h4>4</h4><h5>5</h5><h6>6</h6>',
	paragraphs: '<p>a</p><p> b  c </p><p></p><p><br></p><summary>s</summary>',
	'implied paragraphs': '<div>one <b>two</b><div>three</div>four</div>text<section>s</section>',
	emphasis: '<b>b</b> <strong>s</strong> <i>i</i> <em>e</em> <mark>m</mark> <u>u</u>',
	'empty emphasis': '<p>a<b></b><em> </em>b</p>',
	'merged emphasis':
		'<p><em>a</em><em>b</em><strong>c</strong><strong><em>d</em></strong><strong><em>e</em></strong></p>',
	delete: '<del>d</del> <s>s</s> <strike>st</strike>',
	'inline code':
		'<p><code>a  b</code> <kbd>Ctrl</kbd> <samp>s</samp> <tt>t</tt> <var>v</var> <code>a<br>b</code></p>',
	'merged inline code': '<p><code>a</code><code>b</code><kbd>c</kbd></p>',
	pre: '<pre>\n  a\n    b\n\n\n</pre><listing>l</listing><xmp><b>x</b></xmp>',
	'pre lang': '<pre><code class="x language-js lang">let a = 1;\n</code></pre>',
	'pre lang on pre':
		'<pre class="language-js"><code>a</code></pre><pre class="x lang-py">b</pre><pre lang=rb><code>c</code></pre>',
	'pre wrap': '<pre wrap>a  b</pre><pre wrap="">c  d</pre>',
	plaintext: '<p>a<plaintext>b <i>c</i>',
	blockquote: '<blockquote>a<p>b</p><blockquote>nested</blockquote></blockquote>',
	'thematic break': '<p>a</p><hr><p>b</p>',
	breaks: '<p>a<br>b<br><br>c<br></p>',
	wbr: '<p>long<wbr>word</p>',
	links: '<a href="/x">rel</a> <a href="https://e.com" title=" t  t ">abs</a> <a>none</a> <a href="">empty</a> <a href="a b">space</a>',
	'link and image urls':
		'<a href="https://e.com/€?q=a b">e</a> <a href="/%E2%82%AC">pct</a> <img src="/a b.png" alt=i> <a name=n>named</a>',
	autolink: '<a href="https://e.com">https://e.com</a> <a href="mailto:a@b.c">a@b.c</a>',
	'link around flow': '<a href=x>a<p>b</p>c<ul><li>d</ul></a>',
	'delete around flow': '<del>a<div>b</div><hr>c</del>',
	'nested link and delete around flow': '<del>x<a href=u>a<p>b</p></a>y<p>z</p></del>',
	images: '<img src=a.png alt="A  b" title=T> <img src=b.png> <img alt=x> <img src="">',
	base: '<head><base href="https://example.com/docs/"></head><a href="x">x</a><img src="../i.png"><a href="#h">h</a>',
	'base after link':
		'<a href="x">x</a><base href="https://e.com/"><a href="y">y</a><base href="https://f.com/"><a href="z">z</a>',
	'base inside link': '<a href=x><base href="https://e.com/d/">t</a><a href=y>u</a>',
	'base without href': '<base><base href="https://e.com/"><a href="y">y</a>',
	lists: '<ul><li>a<li>b</ul><ol><li>one<li>two</ol><dir><li>dir</dir>',
	'nested lists': '<ul><li>a<ul><li>b<ol><li>c</ol></ul><li>d</ul>',
	'loose list with a nested list': '<ul><li>A:<ul><li>x</ul><li><p>B<p>C</ul>',
	'list content outside items': '<ul>text<li>a</li>more</ul><ol><b>x</b></ol>',
	'task lists':
		'<ul><li><input type=checkbox checked> done<li><input type=checkbox> todo<li><p><input type=checkbox checked>para</p><li><input type=radio> r</ul>',
	'checkbox options': '<ul><li><input type=checkbox checked> a<li>b <input type=checkbox></ul>',
	'definition list divs': '<dl><div><dt>a<dd>b</div><div><dt>c<dd>d</div></dl><dl></dl><dl><dd>only</dl>',
	table: '<table><thead><tr><th>a<th>b</thead><tbody><tr><td>1<td>2<tr><td>3<td>4</tbody></table>',
	'table headless': '<table><tr><td>1<td>2<tr><td>3<td>4</table>',
	'table th in second row': '<table><tr><td>1<tr><th>2</table>',
	'table align':
		'<table><tr><th align=center>a<th align=right>b<th align=left>c<th align=justify>d<th>e<tr><td>1<td>2<td>3<td>4<td align=right>5</table>',
	'table align holes': '<table><tr><td>a<td align=justify>b<td align=left>c</table>',
	'table align style':
		'<table><tr><th style="text-align: center">a<th style="TEXT-ALIGN:right" align=left>b<th align=right>c</table>',
	'table spans': '<table><tr><th colspan=2>a<th>b<tr><td rowspan=2>1<td>2<td>3<tr><td>4<td>5</table>',
	'table big spans': '<table><tr><td rowspan=5 colspan=3>a<td>b</table>',
	'table ragged': '<table><tr><td>1<tr><td>1<td>2<td>3<tr></table>',
	'table caption and colgroup': '<table><caption>cap</caption><colgroup><col></colgroup><tr><td>x</table>',
	'table empty': '<table></table><table><tr></tr></table>',
	'table nested': '<table><tr><td><table><tr><td>in<td>x<tr><td>y</table><td>out</table>',
	'table cell content': '<table><tr><td><p>a</p><p>b</p><td><ul><li>x</ul><td>a|b</table>',
	'table nowrap': '<table><tr><td nowrap>a   b\n c</td></table>',
	'whitespace in cells': '<table><tr><td><pre>a\n  b</pre><td>c <input type=password> d</table>',
	'table with tfoot': '<table><tfoot><tr><td>f</tfoot><tbody><tr><td>b</table>',
	q: '<p><q>a</q> <q><q>nested</q></q> <q></q> <q><b>b</b></q></p>',
	textarea: '<p><textarea>\n  one\n\n\n two  words \n</textarea> <textarea></textarea></p>',
	media: '<video src=v.mp4 title=t>fallback</video> <video poster=p.png src=v.mp4>alt <b>text</b></video> <audio><source><source src=s.mp3>x</audio>',
	'media fallback with link': '<video src=v.mp4><a href=x>download</a></video> <audio src=a><p>para</p></audio>',
	iframe: '<iframe src=f.html title=" Frame  title "></iframe> <iframe src=f.html></iframe> <iframe title=t></iframe>',
	ignored:
		'<script>x</script><style>y</style><template><p>t</p></template><svg><text>s</text></svg><math><mi>m</mi></math><p>kept</p>',
	'data-mdast ignore':
		'<p>a<span data-mdast=ignore>b</span>c</p><div data-mdast=ignore><p>gone</p></div><p data-mdast="other">kept</p>',
	hidden: '<p>a<span hidden> </span>b <span hidden>x</span> c</p>',
	'display none':
		'<p>a<span style="display: NONE !important">b</span> c<span style="display:inline">d</span></p><div style="color: red; display:none">x</div>',
	'display none in strings and url()':
		'<p>a<span style="content: \'x;display:none;y\'">b</span><span style=\'content: "x\\";display:none;y"\'>c</span><span style="background: url(x;display:none;y)">d</span></p>',
	'flow containers':
		'<article>a</article><aside>b</aside><nav>c</nav><header>d</header><footer>e</footer><main>f</main><figure><img src=x><figcaption>cap</figcaption></figure><fieldset><legend>l</legend>x</fieldset><address>ad</address><center>c</center><hgroup><h1>h</h1></hgroup>',
	'phrasing containers':
		'<p><abbr>a</abbr> <span>s</span> <sup>1</sup> <sub>2</sub> <small>sm</small> <cite>c</cite> <time>t</time> <ins>i</ins> <label>l</label> <button>b</button> <ruby>r<rp>(</rp><rt>t</rt><rp>)</rp></ruby></p>',
	'unknown elements': '<p><x-custom>custom</x-custom> <foo-bar>fb</foo-bar></p><my-block><p>p</p></my-block>',
	'whitespace collapse': '<p>  a \n\t b  </p><p>a <b> b </b> c</p><p>a<b> </b>b</p><div> <span> x </span> </div>',
	'whitespace around blocks': 'a <div> b </div> c <p> d </p> e',
	'whitespace and inline-block': '<p>a <img src=x> b <input value=v> c</p>',
	'adjacent inputs': '<input value="v"><input value="w">',
	'heading ending in a hidden input': '<h1>a <input type="password"></h1>',
	'whitespace in nobr': '<p><nobr>a   b\n c</nobr></p>',
	'whitespace newlines': '<p>a\n\nb\r\nc</p>',
	'text line endings': '<p>a \n b</p>',
	'zero width space': '<p>a\u200B b</p><pre>\u200B</pre>',
	entities: '<p>&amp; &lt; &gt; &quot; &nbsp; &copy; &#x1F600; &#13;</p>',
	'markdown characters': '<p>*star* _u_ `tick` [x] # h 1. x - y &gt; q | p ~~ \\ &lt;b&gt;</p>',
	'code in table': '<table><tr><td><code>a|b</code></table>',
	'head content': '<head><noscript><link rel=stylesheet href=x></noscript></head><body>b',
	'empty document': '',
	'whitespace document': ' \n ',
	'text only': 'just text',
	crlf: '<p>a\r\nb</p>\r\n<pre>x\r\ny\r\n</pre>',
	'to-text in pre': '<pre>a <b>b</b>\n<span>  c  </span></pre>',
	'to-text rows': '<code><table><thead><tr><th>h</thead><tbody><tr><td>a<td>b</tbody></table></code>',
	'link with image': '<a href=x><img src=i.png alt=i></a>',
	'heading with link': '<h2><a href=#x>anchor</a> title</h2>',
	'paragraph trim': '<p> <b> a </b> </p><h1> x </h1>',
	'empty link': '<a href=x></a><p><a href=y></a>z</p>',
	'positions without end tags': '<div><p>a<p>b<ul><li>c<li>d</ul>',
	// Malformed HTML: what HTML error recovery (parse5 and browsers alike) builds decides the Markdown.
	'misnested formatting': '<p><b>a<i>b</b>c</i>d</p>',
	'formatting across a paragraph': '<b>a<p>b</b>c</p>',
	'link around an unclosed paragraph': '<a href=x>a<p>b</a>c</p>',
	'formatting reopened in later blocks': '<p><em>a</p><p>b</p><div>c</div><ul><li>d</ul>',
	'formatting across list items': '<ul><li><b>a<li>b</ul>c',
	'more than three identical formatting elements': '<p><b><b><b><b>x</p><p>y</p>',
	'formatting across table cells': '<table><tr><td><b>a<td>b</table>c',
	'unclosed paragraphs': '<p>a<p>b<div>c</div>d<h1>e</h1>f<ul><li>g</ul>',
	'unclosed options': '<select><option>a<option selected>b<optgroup label=g><option>c</select>',
	'unclosed elements at end of file': '<ul><li><b>a<blockquote>b<table><tr><td>c',
	'stray end tags': '</div>a</span><p>b</i></p></ul>c</table></li>',
	'end p without start (the empty paragraph it makes is dropped)': '<div>a</p>b</div>',
	'end br': 'a</br>b</br >c',
	'omitted table section end tags': '<table><thead><tr><th>h<tbody><tr><td>a<tr><td>b<tfoot><tr><td>f</table>',
	'paragraph in cell before a new row': '<table><tr><td><p>a<tr><td>b</table>',
	'foster parented text': '<table>a<tr><td>b</td></tr>c</table>',
	'foster parented elements': '<table><b>x</b><tr><td>y</td><p>z</p></table>',
	'formatting foster parented and reopened': '<table><b><tr><td>a</td></tr>b</table>',
	'table start tag in a table': '<table><tr><td>a</td><table><tr><td>b</table>c',
	'table in paragraph, no-quirks': '<!doctype html><p>a<table><tr><td>b</table>c',
	'table in paragraph, quirks': '<p>a<table><tr><td>b</table>c',
	'table in paragraph, limited quirks':
		'<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd"><p>a<table><tr><td>b</table>c',
	'unclosed links': '<a href=1>a<a href=2>b<p><a href=3>c<a href=4>d',
	'headings in headings': '<h1>a<h2>b</h2>c</h1><h3>d</h4>e',
	'list items outside lists': '<li>a<li>b<p>c<li>d',
	'nested forms': '<form><p>a<form><p>b</form>c</form>',
	'pre leading newline': '<pre>\n\na</pre><pre>\nb</pre><listing>\n\nl</listing><textarea>\n\nt</textarea>',
	'raw text with tags':
		'<script><p>a</script><style></style><p>b</style><title><b>t</b></title><p><textarea><b>x</textarea>',
	'script end tag variants': '<script>x</scripty>y</SCRIPT >z<p>after</p>',
	'cr and crlf': '<p>a\r\nb\rc</p><pre>\r\nx\r\r\ny</pre>',
	'nul characters': '<p>a\u0000b</p><pre>c\u0000</pre><textarea>\u0000</textarea><script>\u0000</script>',
	'noscript with scripting off': '<head><noscript><p>a</p></noscript></head><p>b<noscript><b>c</b></noscript>d</p>',
	'html inside svg':
		'<p><svg><text>a<b>b</b>c</text></svg>d</p><svg><foreignObject><p>e</p></foreignObject><desc><i>f</i></desc></svg><svg><font color=red>g</font></svg><svg><font>h</font></svg>',
	'html inside mathml':
		'<math><mi><b>x</b></mi><annotation-xml encoding="text/html"><p>y</p></annotation-xml></math><math><p>z</p></math>',
	template: '<template><p>a</template><p>b</p><table><template><tr><td>c</template><tr><td>d</table><template>e',
	'character references without semicolons':
		'<p>&amp &lt &copy &notin; &notit &noti; &ampx &#65 &#x41 &#0; &#xD800; &#x110000; &#128;</p>',
	'character references in attributes':
		'<a href="?a=1&copy=2&amp;b=3&lt=4&notit" title="&quot&lt;&notit;">x</a> <img src="i.png?&para=1" alt="a&ampb&amp">',
	'duplicate attributes':
		'<a href=1 href=2 title=a title=b>x</a><ol start=3 start=5><li>y</ol><ul><li><input type=checkbox type=radio checked>z</ul>',
	'base variants that stay absolute':
		'<p><a href=a>a</a></p><BASE HREF=" https://e.com/d/ "><base href="../x/"><a href=b>b</a> <img src="//cdn.e.com/i.png"> <a href="?q">q</a>',
	'stray html, head and body tags': '<p>a</p><body class=x><html lang=en><head><p>b</head></body></html>c',
	'image tag': '<p><image src=a.png alt=x></p>',
	'unquoted and unspaced attributes':
		'<a href=x/>a</a> <a href = "y" >b</a> <a href=\'z\'title=t>c</a> <img src=i.png/>',
	'end of file inside a tag': '<p>a<b class="x',
	'lone less-than signs': '<p>a < b <3 <>d</p>',
	'uppercase tags': '<P>a<B>b</b></p><UL><LI>c</ul>',
	'empty paragraph': '<p>x</p><br><p>a</p>',
	'list without items': '<ul><li>a</li><ul></ul><li>b</li></ul>',
};

// Cases with options, as [name, html, options].
export const withOptions: [string, string, HtmlToMarkdownOptions][] = [
	[
		'stringify options',
		'<h1>a</h1><ul><li>x</ul><ol><li>y<li>z</ol><hr><p><em>e</em> <strong>s</strong></p><pre><code>c</code></pre>',
		{
			bullet: '-',
			bulletOrdered: ')',
			emphasis: '_',
			strong: '_',
			rule: '-',
			setext: true,
			incrementListMarker: false,
		},
	],
	[
		'table options',
		'<table><tr><th>aaaa<th>b<tr><td>1<td>22</table>',
		{ tableCellPadding: false, tablePipeAlign: false },
	],
];
