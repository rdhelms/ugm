// Reads XML for programs that want to be told of each part (SAX), by the library's own reader that is asked for each part (kXML).
package org.apache.harmony.xml;

import java.io.*;
import org.kxml2.io.KXmlParser;
import org.xml.sax.*;
import org.xml.sax.helpers.AttributesImpl;
import org.xmlpull.v1.*;

final class ExpatReader$Native {
  static void parse(ExpatReader r, Reader in, String open, String system) throws IOException, SAXException { new Told(r, open, system).all(in, null, null); }
  static void parse(ExpatReader r, InputStream in, String set, String open, String system) throws IOException, SAXException { new Told(r, open, system).all(null, in, set); }
}
final class Told implements Locator {
  private final ExpatReader r; private final String open, system; private final KXmlParser p = new KXmlParser();
  Told(ExpatReader r, String open, String system) { this.r = r; this.open = open; this.system = system; }
  public String getPublicId() { return open; }
  public String getSystemId() { return system; }
  public int getLineNumber() { return p.getLineNumber(); }
  public int getColumnNumber() { return p.getColumnNumber(); }
  void all(Reader in, InputStream bytes, String set) throws IOException, SAXException {
    ContentHandler to = r.contentHandler;
    boolean spaces = r.isNamespaceProcessingEnabled(), prefixes = r.getFeature("http://xml.org/sax/features/namespace-prefixes");
    boolean any = false;
    try {
      p.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, spaces);
      p.setFeature(XmlPullParser.FEATURE_PROCESS_DOCDECL, true);
      if (in != null) p.setInput(in); else p.setInput(bytes, set);
      if (to != null) { to.setDocumentLocator(this); to.startDocument(); }
      for (int k = p.nextToken(); k != XmlPullParser.END_DOCUMENT; k = p.nextToken()) {
        if (k == XmlPullParser.START_TAG) {
          any = true;
          if (to == null) continue;
          AttributesImpl a = new AttributesImpl();
          if (spaces) for (int i = p.getNamespaceCount(p.getDepth() - 1); i < p.getNamespaceCount(p.getDepth()); i++) {
            String x = p.getNamespacePrefix(i);
            to.startPrefixMapping(x == null ? "" : x, p.getNamespaceUri(i));
            if (prefixes) a.addAttribute("", "", x == null ? "xmlns" : "xmlns:" + x, "CDATA", p.getNamespaceUri(i));
          }
          for (int i = 0; i < p.getAttributeCount(); i++) {
            String n = p.getAttributeName(i), q = p.getAttributePrefix(i);
            q = q == null || q.length() == 0 ? n : q + ":" + n;
            if (a.getIndex(q) >= 0) throw fault("duplicate attribute");
            if (spaces) a.addAttribute(p.getAttributeNamespace(i), n, q, "CDATA", p.getAttributeValue(i)); else a.addAttribute("", n, n, "CDATA", p.getAttributeValue(i));
          }
          if (spaces) to.startElement(p.getNamespace(), p.getName(), whole(), a); else to.startElement("", "", p.getName(), a);
        } else if (k == XmlPullParser.END_TAG) {
          if (to == null) continue;
          if (spaces) to.endElement(p.getNamespace(), p.getName(), whole()); else to.endElement("", "", p.getName());
          if (spaces) for (int i = p.getNamespaceCount(p.getDepth()) - 1; i >= p.getNamespaceCount(p.getDepth() - 1); i--) { String x = p.getNamespacePrefix(i); to.endPrefixMapping(x == null ? "" : x); }
        } else if (k == XmlPullParser.TEXT || k == XmlPullParser.ENTITY_REF || k == XmlPullParser.CDSECT || k == XmlPullParser.IGNORABLE_WHITESPACE) {
          if (p.getDepth() == 0) continue;
          String s = p.getText();
          if (s == null) throw fault("undefined entity");
          boolean raw = k == XmlPullParser.CDSECT && r.lexicalHandler != null;
          if (raw) r.lexicalHandler.startCDATA();
          if (to != null && s.length() > 0) to.characters(s.toCharArray(), 0, s.length());
          if (raw) r.lexicalHandler.endCDATA();
        } else if (k == XmlPullParser.COMMENT) {
          if (r.lexicalHandler != null) { String s = p.getText(); r.lexicalHandler.comment(s.toCharArray(), 0, s.length()); }
        } else if (k == XmlPullParser.PROCESSING_INSTRUCTION) {
          String s = p.getText();
          int at = 0;
          while (at < s.length() && s.charAt(at) > ' ') at++;
          if (to != null) to.processingInstruction(s.substring(0, at), s.substring(at).trim());
        } else if (k == XmlPullParser.DOCDECL && r.lexicalHandler != null) { r.lexicalHandler.startDTD(p.getRootElementName(), p.getPublicId(), p.getSystemId()); r.lexicalHandler.endDTD(); }
      }
      if (!any) throw fault("no element found");
      if (to != null) to.endDocument();
    } catch (XmlPullParserException e) {
      SAXParseException f = fault(e.getMessage());
      if (r.errorHandler != null) r.errorHandler.fatalError(f);
      throw f;
    }
  }
  private String whole() { String q = p.getPrefix(); return q == null || q.length() == 0 ? p.getName() : q + ":" + p.getName(); }
  private SAXParseException fault(String s) { return new SAXParseException(s, this); }
}
