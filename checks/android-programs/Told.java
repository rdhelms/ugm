import android.graphics.Bitmap;

// What a program of cases tells: for each case a line with its name and a number made from all that the case gave.
public class Told {
  static final boolean WHOLE = false; // true: the line has what the case gave in place of the number

  static void tell(String name, String gave) {
    int h = 0;
    for (int i = 0; i < gave.length(); i++) h = (h ^ gave.charAt(i)) * 0x01000193;
    System.out.println(name + " " + (WHOLE ? plain(gave) : Integer.toHexString(h)));
  }

  static String plain(String s) {
    StringBuilder o = new StringBuilder();
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c >= ' ' && c < 127) o.append(c);
      else o.append("\\u").append(Integer.toHexString(0x10000 | c).substring(1));
    }
    return o.toString();
  }

  // The size of a picture and the colour of every dot of it.
  static void tell(String name, Bitmap b) {
    int w = b.getWidth(), h = b.getHeight();
    int[] d = new int[w * h];
    b.getPixels(d, 0, w, 0, 0, w, h);
    StringBuilder o = new StringBuilder().append(w).append('x').append(h);
    for (int i = 0; i < d.length;) {
      int j = i;
      while (j < d.length && d[j] == d[i]) j++;
      o.append(' ').append(Integer.toHexString(d[i])).append('*').append(j - i);
      i = j;
    }
    tell(name, o.toString());
  }
}
