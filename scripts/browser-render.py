"""Pyodide entry point. Only figure URLs leave the worker."""
import ipaddress
import json
from pathlib import Path
from urllib.parse import urlsplit

from js import URL, fetchFigure
from markdown_columns import RenderOptions, article_tokens, image_node, parse_article, render_article


def figure_urls(nodes):
    for node in nodes:
        image = image_node(node)
        if image:
            yield image['attrs']['url']
        else:
            yield from figure_urls(node.get('children', []))


async def render(payload):
    data = json.loads(payload)
    article = parse_article(data['markdown'])
    article.title = data['title'] or article.title
    article.author = data['author']
    figures = {}
    urls = dict.fromkeys(figure_urls(article_tokens(article)))
    if len(urls) > 40:
        raise ValueError('A document can contain at most 40 distinct figures.')
    for url in urls:
        parts = urlsplit(url)
        if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or '\\' in url:
            raise ValueError('Browser rendering requires public HTTPS figure URLs.')
        # Validate the browser's canonical form, including numeric IPv4 aliases.
        host = URL.new(url).hostname.strip('[]').rstrip('.')
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            if '.' not in host or host.endswith(('.local', '.localhost', '.internal')):
                raise ValueError('Use a public figure URL.')
        else:
            if not address.is_global:
                raise ValueError('Private network image addresses are not allowed.')
        figures[url] = bytes((await fetchFigure(url)).to_py())
    options = RenderOptions(data['pageSize'], data['typeface'], data['startOnRight'],
                            data['duplex'], data['grayscale'], data['midpoint'],
                            allow_local_images=False, figures=figures)
    return render_article(article, Path('result.pdf'), options=options)
