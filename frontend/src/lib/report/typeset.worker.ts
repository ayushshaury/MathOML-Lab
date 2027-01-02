/**
 * Sets the pages of the report with Typst, inside the browser. The design is public/report/report.typ.
 * The engine is about 11 MB to download. It starts as soon as the worker does, and then sets one report after the other.
 */
import init, { TypstCompilerBuilder } from "@myriaddreamin/typst-ts-web-compiler";

/** First where the site lives, then what to print */
export type Order = { home: string } | { story: string; pictures: { file: string; bytes: Uint8Array }[] };
const scope = self as unknown as { onmessage: (e: MessageEvent<Order>) => void; postMessage: (m: unknown, moved?: Transferable[]) => void };

const ENGINE = new URL("@myriaddreamin/typst-ts-web-compiler/wasm", import.meta.url);
/** Its size once unpacked, to show how far the download is */
const UNPACKED = 28_325_178;
const FONTS = ["PlusJakartaSans-Regular", "PlusJakartaSans-SemiBold", "PlusJakartaSans-Bold", "InstrumentSerif-Regular", "InstrumentSerif-Italic"];
/** Fonts for letters that those lack, loaded only for tables that have them */
const MORE: [RegExp, string[]][] = [
  [/[\u0180-\u024f\u0370-\u052f\u1f00-\u1fff]/, ["NotoSans-Regular", "NotoSans-SemiBold"]],
  [/[\u0900-\u097f]/, ["NotoSansDevanagari-Regular", "NotoSansDevanagari-SemiBold"]],
];

async function get(url: string | URL): Promise<Response> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return answer;
}
const bytes = async (url: string) => new Uint8Array(await (await get(url)).arrayBuffer());

async function engine() {
  const answer = await get(ENGINE);
  let [got, told] = [0, 0];
  const counted = answer.body!.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(part, out) {
      got += part.length;
      const share = Math.min(Math.floor((got / UNPACKED) * 100), 100);
      if (share > told) scope.postMessage({ loaded: (told = share) });
      out.enqueue(part);
    },
  }));
  await init({ module_or_path: new Response(counted, { headers: { "Content-Type": "application/wasm" } }) });
}

async function start(home: string) {
  const fontsOf = (names: string[]) => Promise.all(names.map((n) => bytes(`${home}/report/fonts/${n}.ttf`)));
  const [design, logo, fonts] = await Promise.all([get(`${home}/report/report.typ`).then((r) => r.text()), bytes(`${home}/report/logo.svg`), fontsOf(FONTS), engine()]);
  return { design, logo, fonts, fontsOf };
}
let started: ReturnType<typeof start> | null = null;

scope.onmessage = async ({ data }) => {
  try {
    if ("home" in data) {
      started = start(data.home);
      await started;
      return scope.postMessage({ ok: true });
    }
    const { design, logo, fonts, fontsOf } = await started!;
    const builder = new TypstCompilerBuilder();
    builder.set_dummy_access_model();
    for (const f of [...fonts, ...(await fontsOf(MORE.filter(([letters]) => letters.test(data.story)).flatMap(([, names]) => names)))]) await builder.add_raw_font(f);
    const typst = await builder.build();
    typst.add_source("/main.typ", design);
    typst.map_shadow("/story.json", new TextEncoder().encode(data.story));
    typst.map_shadow("/logo.svg", logo);
    for (const p of data.pictures) typst.map_shadow(`/${p.file}`, p.bytes);
    const { result, diagnostics } = typst.compile("/main.typ", undefined, "pdf", 3) as { result?: Uint8Array; diagnostics?: unknown };
    typst.free();
    if (!result) throw new Error(JSON.stringify(diagnostics));
    scope.postMessage({ ok: result }, [result.buffer]);
  } catch (e) {
    scope.postMessage({ error: String((e as Error)?.message ?? e) });
  }
};
