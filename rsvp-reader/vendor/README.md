Code by other people, copied here so that the reader works offline and nothing loads from elsewhere.

A new version needs a new file name. Phones that already have a file from this folder don't look for changes in it (see `../sw.js`).

| File | What it does | From | License |
| --- | --- | --- | --- |
| `pdfjs-6.5.438.js`, `.worker.js`, `.renderer.js` | Reads PDF files, and draws their pages for the recognizer | [pdfjs-dist](https://github.com/mozilla/pdf.js) 6.5.438, the `legacy` build | Apache 2.0 (`apache-2.0.LICENSE.txt`) |
| `pdfjs-6.5.438/` | Unpacks three kinds of pictures and colors found in PDF files | the `wasm` folder of the same package | In the folder, two for each: the original (`LICENSE_…`) and the version for browsers (`LICENSE_PDFJS_…`) |
| `tesseract-7.0.0-simd`, `-relaxedsimd` (`.js`, `.wasm`) | The recognizer: reads the words off a picture of a page. The second one is faster, and phones that can run it get it | [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 7.0.0, the `-lstm` files, with an `export` line added at the end | Apache 2.0 (`apache-2.0.LICENSE.txt`). [Leptonica](https://github.com/DanBloomberg/leptonica) is built into it: BSD (`leptonica.LICENSE.txt`) |
| `tesseract-eng-4.1.0.traineddata.gz` | What the recognizer knows about English | [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) 4.1.0, compressed | Apache 2.0, © Hewlett Packard Company and Google Inc. (`apache-2.0.LICENSE.txt`) |
| `readability-0.6.0.js` | Finds the article in a web page | [@mozilla/readability](https://github.com/mozilla/readability) 0.6.0, with an `export` line added at the end | Apache 2.0, © 2010 Arc90 Inc. (`apache-2.0.LICENSE.txt`) |
| `marked-18.4.4.js` | Reads Markdown | [marked](https://github.com/markedjs/marked) 18.4.4, with the source map line removed | MIT (`marked.LICENSE.txt`) |

The typeface in `../fonts` is [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next), made by the Braille Institute so that letters are hard to confuse. Its license is the SIL Open Font License (`../fonts/LICENSE.txt`).
