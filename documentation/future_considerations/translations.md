# Future considerations and improvements

## Translations

https://generaltranslation.com/
(translation as some kind of js component wrapper instead of the complicated [lang] structure we have now. consider if in the future we want to add language support for all languages)

works like:

import { T } from 'gt-next';

<T>
  <h1>Title</h1>
  <p>This content is translated automatically.</p>
</T>


instead of maintaining our en.json/es.json/ca.json, their gtx-cli translate command calls GT's AI translation API at build time, generates the translations, and serves them from their CDN. 
In dev, translations happen on-demand so you see live results when switching locales; in production they're pre-generated so there's no runtime cost. 

Cost as of 2026 would be around 1-2€/language for a full translation of the entire site (cost is per token usage). Adding future pages to translate would cost only a few cents each.
~1000 words (currently) in /dictionaries/en.json -> 10€/10.000 tokens = 1€