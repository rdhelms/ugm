// Short messages: javax.wireless.messaging (JSR 120). The machine sends and receives none, since no connection opens.
package javax.wireless.messaging;

import java.io.*;
import java.util.Date;
import javax.microedition.io.Connection;

public interface Message { String getAddress(); void setAddress(String s); Date getTimestamp(); }
public interface TextMessage extends Message { String getPayloadText(); void setPayloadText(String s); }
public interface BinaryMessage extends Message { byte[] getPayloadData(); void setPayloadData(byte[] b); }
public interface MessageListener { void notifyIncomingMessage(MessageConnection c); }
public interface MessageConnection extends Connection {
  String TEXT_MESSAGE = "text", BINARY_MESSAGE = "binary";
  Message newMessage(String type);
  Message newMessage(String type, String address);
  void send(Message m) throws IOException, InterruptedIOException;
  Message receive() throws IOException, InterruptedIOException;
  void setMessageListener(MessageListener l) throws IOException;
  int numberOfSegments(Message m);
}
