// There is no chip that draws: every window is drawn by android.graphics.
package android.view;
final class GLES20Canvas$Native { static boolean nIsAvailable() { return false; } }
final class HardwareRenderer$Native {
  static void nSetupShadersDiskCache(String file) {}
  static boolean nLoadProperties() { return false; }
}
