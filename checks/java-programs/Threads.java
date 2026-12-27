// Threads and what they wait for.
import java.util.*;
public class Threads {
  static void say(String s) { System.out.println(s); }
  static int count;
  static final Object LOCK = new Object();
  public static void main(String[] args) throws Exception {
    Box box = new Box();
    Thread giver = new Job(0, box);
    say(giver.isAlive() + "");
    giver.start();
    int sum = 0;
    for (int v; (v = box.take()) >= 0;) sum += v;
    giver.join();
    say(sum + " " + giver.isAlive());
    Thread[] all = new Thread[6];
    for (int i = 0; i < all.length; i++) {
      all[i] = new Thread(new Job(1, null));
      all[i].start();
    }
    for (int i = 0; i < all.length; i++) all[i].join();
    say("" + count);
    Thread sleeper = new Job(2, null);
    sleeper.start();
    Thread.sleep(20);
    sleeper.interrupt();
    sleeper.join();
    long before = System.currentTimeMillis();
    synchronized (LOCK) { LOCK.wait(50); }
    long took = System.currentTimeMillis() - before;
    say((took >= 49 && took < 1000) + "");
    StringBuffer order = new StringBuffer();
    Timer timer = new Timer();
    timer.schedule(new Mark('c', 1, order), 90);
    timer.schedule(new Mark('a', 1, order), 30);
    timer.schedule(new Mark('b', 3, order), 5, 15);
    Thread.sleep(300);
    timer.cancel();
    say(order.toString());
    Thread t = new Thread(new Job(3, box));
    t.setPriority(Thread.MAX_PRIORITY);
    t.start();
    t.join();
    say(t.getPriority() + " " + Thread.currentThread().getPriority());
    try { t.start(); say("started again"); } catch (IllegalThreadStateException e) { say("it is over"); }
  }
}

class Box {
  private int v;
  private boolean full;
  synchronized void put(int n) throws InterruptedException { while (full) wait(); v = n; full = true; notifyAll(); }
  synchronized int take() throws InterruptedException { while (!full) wait(); full = false; notifyAll(); return v; }
}

class Job extends Thread {
  private final int what;
  private final Box box;
  Job(int w, Box b) { what = w; box = b; }
  public void run() {
    try {
      switch (what) {
        case 0:
          for (int i = 0; i < 50; i++) box.put(i * i);
          box.put(-1);
          break;
        case 1:
          for (int k = 0; k < 3000; k++) synchronized (Threads.LOCK) { int c = Threads.count; if (k % 100 == 0) Thread.yield(); Threads.count = c + 1; }
          break;
        case 2:
          Thread.sleep(100000);
          Threads.say("slept");
          break;
        case 3:
          synchronized (box) { synchronized (box) { Threads.say("twice, by " + (Thread.currentThread() != null)); } }
      }
    } catch (InterruptedException e) { Threads.say("interrupted " + isInterrupted()); }
  }
}
class Mark extends TimerTask {
  private final char mark;
  private int left;
  private final StringBuffer to;
  Mark(char c, int n, StringBuffer b) { mark = c; left = n; to = b; }
  public void run() { if (--left == 0) { cancel(); to.append(mark); } }
}
