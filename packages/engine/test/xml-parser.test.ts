import { describe, expect, it } from "vitest";
import { parseXml, XmlSyntaxError, type XmlElement, type XmlNode } from "../src/xml/index.ts";

function parse(text: string): XmlElement {
  return parseXml("Test.xml", text).root;
}

function element(node: XmlNode | undefined): XmlElement {
  if (node?.kind !== "element") throw new Error(`expected an element, got ${JSON.stringify(node)}`);
  return node;
}

function syntaxError(text: string): XmlSyntaxError {
  try {
    parseXml("Bad.xml", text);
  } catch (error) {
    if (error instanceof XmlSyntaxError) return error;
    throw error;
  }
  throw new Error("expected a syntax error");
}

describe("parseXml", () => {
  it("reads elements, attributes in both quote styles and self-closing tags", () => {
    const root = parse(`<Ui a="1" b='two' c = "x 'y'"><Frame name="F"/><Button></Button></Ui>`);
    expect(root.name).toBe("Ui");
    expect([...root.attributes]).toEqual([
      ["a", "1"],
      ["b", "two"],
      ["c", "x 'y'"],
    ]);
    expect(root.children.map((child) => element(child).name)).toEqual(["Frame", "Button"]);
    expect(element(root.children[0]).attributes.get("name")).toBe("F");
    expect(element(root.children[1]).children).toEqual([]);
  });

  it("skips the XML declaration, a byte order mark, comments and processing instructions", () => {
    const root = parse(`\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- head -->\n<Ui><!-- inside --><?pi data?><Frame/></Ui>\n<!-- tail -->\n`);
    expect(root.children.map((child) => element(child).name)).toEqual(["Frame"]);
  });

  it("expands predefined and numeric entities in text and attributes", () => {
    const root = parse(`<Ui v="&lt;&amp;&gt;&quot;&apos;&#65;&#x42;">a &amp;&amp; b &lt; c&#x263A;</Ui>`);
    expect(root.attributes.get("v")).toBe(`<&>"'AB`);
    expect(root.children).toEqual([{ kind: "text", text: "a && b < c\u263A", line: 1, column: 46 }]);
  });

  it("joins CDATA sections with the surrounding text", () => {
    const root = parse(`<Script>if a <![CDATA[< b and c > d]]> then end</Script>`);
    expect(root.children).toEqual([{ kind: "text", text: "if a < b and c > d then end", line: 1, column: 9 }]);
  });

  it("drops whitespace-only text and keeps text around child elements", () => {
    const root = parse(`<Ui>\n\t<A/>\n\tbody\n\t<B/>\n</Ui>`);
    expect(root.children.map((child) => child.kind)).toEqual(["element", "text", "element"]);
    expect(root.children[1]).toMatchObject({ kind: "text", text: "\n\tbody\n\t", line: 2, column: 6 });
  });

  it("turns tabs and newlines in attribute values into spaces", () => {
    expect(parse(`<Ui v="a\tb\nc"/>`).attributes.get("v")).toBe("a b c");
  });

  it("records 1-based lines and columns of elements", () => {
    const root = parse(`<Ui>\n  <Frame>\n\t\t<Size x="1"/>\n  </Frame>\n</Ui>`);
    const frame = element(root.children[0]);
    expect(root).toMatchObject({ line: 1, column: 1 });
    expect(frame).toMatchObject({ line: 2, column: 3 });
    expect(element(frame.children[0])).toMatchObject({ line: 3, column: 3 });
  });

  it.each([
    [`<Ui>\n  <Frame>\n  </Button>\n</Ui>`, 3, 3, "expected </Frame>, found </Button>"],
    [`<Ui>\n  <Frame>`, 2, 3, "<Frame> is not closed"],
    [`<Ui\n  name="x"`, 1, 1, "<Ui> is not closed"],
    [`<Ui name=x/>`, 1, 10, 'value of attribute "name" must be quoted'],
    [`<Ui a="1" a="2"/>`, 1, 11, 'duplicate attribute "a" on <Ui>'],
    [`<Ui a="1"b="2"/>`, 1, 10, 'expected whitespace, ">" or "/>" in <Ui>'],
    [`<Ui a "1"/>`, 1, 7, 'expected "=" after attribute "a"'],
    [`<Ui a="1/>`, 1, 7, 'value of attribute "a" is not closed'],
    [`<Ui a="<"/>`, 1, 8, '"<" in the value of attribute "a"'],
    [`<Ui>\n &nbsp;</Ui>`, 2, 2, 'unknown entity "&nbsp;"'],
    [`<Ui>a & b</Ui>`, 1, 7, '"&" that does not start an entity'],
    [`<Ui><!-- open</Ui>`, 1, 5, "comment is not closed"],
    [`<Ui><![CDATA[ open</Ui>`, 1, 5, "CDATA section is not closed"],
    [`<!DOCTYPE ui>\n<Ui/>`, 1, 1, "markup declarations are not supported"],
    [`<Ui/>\n<Ui/>`, 2, 1, "more than one root element"],
    [`<Ui/>\ntrailing`, 2, 1, "text after the root element"],
    [`leading<Ui/>`, 1, 1, "text before the root element"],
    [`  <!-- only a comment -->  `, 1, 28, "no root element"],
    [`<1Ui/>`, 1, 2, "expected element name"],
  ])("reports malformed input %j at line %i column %i", (text, line, column, reason) => {
    const error = syntaxError(text);
    expect({ file: error.file, line: error.line, column: error.column, reason: error.reason }).toEqual({ file: "Bad.xml", line, column, reason });
    expect(error.message).toBe(`Bad.xml:${line}:${column}: ${reason}`);
  });
});
