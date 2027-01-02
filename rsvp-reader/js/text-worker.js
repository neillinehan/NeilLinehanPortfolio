// Makes text of the pages of a scan, each time more of them have been read. For a whole book that takes a moment, so it's
// done here, apart from the page, where the words go on. See unfinished.js.

import { pagesToText } from './pdftext.js';
import { contents } from './text.js';
import { buildWords } from './words.js';

let pages, outline;

onmessage = ({ data }) => {
  if (data.pages) ({ pages, outline } = data);
  else if (data.read) pages[data.page] = data.read;
  else {
    const { blocks, toc } = pagesToText({ pages, outline });
    postMessage({ blocks, toc: contents(blocks, toc), built: buildWords(blocks) });
  }
};
