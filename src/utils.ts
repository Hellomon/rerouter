import { overrideConsole } from './overrides';
import { DEFAULT_REROUTER_CONFIG } from './defaults';
import { console } from './console';

var samsungDeviceKnown = false;
var samsungDevice = false;

export class Utils {
  public static identityColor(e1: RGB, e2: RGB) {
    const mean = (e1.r + e2.r) / 2;
    const r = e1.r - e2.r;
    const g = e1.g - e2.g;
    const b = e1.b - e2.b;
    return 1 - Math.sqrt((((512 + mean) * r * r) >> 8) + 4 * g * g + (((767 - mean) * b * b) >> 8)) / 768;
  }

  public static formatXYRGB(xyrgb: XYRGB): string {
    const keys: (keyof XYRGB)[] = Object.keys(xyrgb) as (keyof XYRGB)[];
    const formatObj: { [k: string]: string } = {};
    for (const k of keys) {
      let str = `${xyrgb[k]}`;
      while (str.length < 3) {
        str = ' ' + str;
      }
      formatObj[k] = str;
    }
    const { x, y, r, g, b } = formatObj;
    return `{ x: ${x}, y: ${y}, r: ${r}, g: ${g}, b: ${b} }`;
  }

  public static sleep(during: number) {
    while (during > 200) {
      during -= 200;
      sleep(200);
    }
    if (during > 0) {
      sleep(during);
    }
  }

  public static timeLabel(timezoneOffsetHours: number | undefined = undefined): string {
    const date = new Date();

    // If timezone offset is specified, adjust the date
    if (timezoneOffsetHours !== undefined) {
      const systemOffset = -date.getTimezoneOffset() / 60;
      const hoursDiff = timezoneOffsetHours - systemOffset;
      date.setTime(date.getTime() + hoursDiff * 3600000);
    }

    // Format the date components (will use local time display)
    const YYYY = date.getFullYear();
    const MM = ('0' + (date.getMonth() + 1)).slice(-2); // Months are 0-based
    const DD = ('0' + date.getDate()).slice(-2);
    const HH = ('0' + date.getHours()).slice(-2);
    const mm = ('0' + date.getMinutes()).slice(-2);
    const ss = ('0' + date.getSeconds()).slice(-2);

    return `${YYYY}-${MM}-${DD} ${HH}:${mm}:${ss}`;
  }

  public static startApp(packageName: string) {
    execute(
      `BOOTCLASSPATH=/system/framework/core.jar:/system/framework/conscrypt.jar:/system/framework/okhttp.jar:/system/framework/core-junit.jar:/system/framework/bouncycastle.jar:/system/framework/ext.jar:/system/framework/framework.jar:/system/framework/framework2.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/mms-common.jar:/system/framework/android.policy.jar:/system/framework/services.jar:/system/framework/apache-xml.jar:/system/framework/webviewchromium.jar am start -n ${packageName} || true`
    );
    execute(
      `ANDROID_DATA=/data BOOTCLASSPATH=/system/framework/core-oj.jar:/system/framework/core-libart.jar:/system/framework/conscrypt.jar:/system/framework/okhttp.jar:/system/framework/core-junit.jar:/system/framework/bouncycastle.jar:/system/framework/ext.jar:/system/framework/framework.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/ims-common.jar:/system/framework/mms-common.jar:/system/framework/android.policy.jar:/system/framework/apache-xml.jar:/system/framework/org.apache.http.legacy.boot.jar am start -n ${packageName} || true`
    );
    execute(`ANDROID_DATA=/data monkey --pct-syskeys 0 -p ${packageName} -c android.intent.category.LAUNCHER 1 || true`);
    execute(
      'ANDROID_BOOTLOGO=1 ' +
      'ANDROID_ROOT=/system ' +
      'ANDROID_ASSETS=/system/app ' +
      'ANDROID_DATA=/data ' +
      'ANDROID_STORAGE=/storage ' +
      'ANDROID_ART_ROOT=/apex/com.android.art ' +
      'ANDROID_I18N_ROOT=/apex/com.android.i18n ' +
      'ANDROID_TZDATA_ROOT=/apex/com.android.tzdata ' +
      'EXTERNAL_STORAGE=/sdcard ' +
      'ASEC_MOUNTPOINT=/mnt/asec ' +
      'BOOTCLASSPATH=/apex/com.android.art/javalib/core-oj.jar:/apex/com.android.art/javalib/core-libart.jar:/apex/com.android.art/javalib/core-icu4j.jar:/apex/com.android.art/javalib/okhttp.jar:/apex/com.android.art/javalib/bouncycastle.jar:/apex/com.android.art/javalib/apache-xml.jar:/system/framework/framework.jar:/system/framework/ext.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/ims-common.jar:/system/framework/framework-atb-backward-compatibility.jar:/apex/com.android.conscrypt/javalib/conscrypt.jar:/apex/com.android.media/javalib/updatable-media.jar:/apex/com.android.mediaprovider/javalib/framework-mediaprovider.jar:/apex/com.android.os.statsd/javalib/framework-statsd.jar:/apex/com.android.permission/javalib/framework-permission.jar:/apex/com.android.sdkext/javalib/framework-sdkextensions.jar:/apex/com.android.wifi/javalib/framework-wifi.jar:/apex/com.android.tethering/javalib/framework-tethering.jar ' +
      'DEX2OATBOOTCLASSPATH=/apex/com.android.art/javalib/core-oj.jar:/apex/com.android.art/javalib/core-libart.jar:/apex/com.android.art/javalib/core-icu4j.jar:/apex/com.android.art/javalib/okhttp.jar:/apex/com.android.art/javalib/bouncycastle.jar:/apex/com.android.art/javalib/apache-xml.jar:/system/framework/framework.jar:/system/framework/ext.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/ims-common.jar:/system/framework/framework-atb-backward-compatibility.jar ' +
      'SYSTEMSERVERCLASSPATH=/system/framework/com.android.location.provider.jar:/system/framework/services.jar:/system/framework/ethernet-service.jar:/apex/com.android.permission/javalib/service-permission.jar:/apex/com.android.ipsec/javalib/android.net.ipsec.ike.jar ' +
      `monkey --pct-syskeys 0 -p ${packageName} -c android.intent.category.LAUNCHER 1 || true`
    );
    // android 12
    execute(
      'ANDROID_BOOTLOGO=1 ' +
      'ANDROID_ROOT=/system ' +
      'ANDROID_ASSETS=/system/app ' +
      'ANDROID_DATA=/data ' +
      'ANDROID_STORAGE=/storage ' +
      'ANDROID_ART_ROOT=/apex/com.android.art ' +
      'ANDROID_I18N_ROOT=/apex/com.android.i18n ' +
      'ANDROID_TZDATA_ROOT=/apex/com.android.tzdata ' +
      'EXTERNAL_STORAGE=/sdcard ' +
      'ASEC_MOUNTPOINT=/mnt/asec ' +
      'BOOTCLASSPATH=/apex/com.android.art/javalib/core-oj.jar:/apex/com.android.art/javalib/core-libart.jar:/apex/com.android.art/javalib/okhttp.jar:/apex/com.android.art/javalib/bouncycastle.jar:/apex/com.android.art/javalib/apache-xml.jar:/system/framework/framework.jar:/system/framework/framework-graphics.jar:/system/framework/ext.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/ims-common.jar:/apex/com.android.i18n/javalib/core-icu4j.jar:/apex/com.android.appsearch/javalib/framework-appsearch.jar:/apex/com.android.conscrypt/javalib/conscrypt.jar:/apex/com.android.ipsec/javalib/android.net.ipsec.ike.jar:/apex/com.android.media/javalib/updatable-media.jar:/apex/com.android.mediaprovider/javalib/framework-mediaprovider.jar:/apex/com.android.os.statsd/javalib/framework-statsd.jar:/apex/com.android.permission/javalib/framework-permission.jar:/apex/com.android.permission/javalib/framework-permission-s.jar:/apex/com.android.scheduling/javalib/framework-scheduling.jar:/apex/com.android.sdkext/javalib/framework-sdkextensions.jar:/apex/com.android.tethering/javalib/framework-connectivity.jar:/apex/com.android.tethering/javalib/framework-tethering.jar:/apex/com.android.wifi/javalib/framework-wifi.jar ' +
      'DEX2OATBOOTCLASSPATH=/apex/com.android.art/javalib/core-oj.jar:/apex/com.android.art/javalib/core-libart.jar:/apex/com.android.art/javalib/core-icu4j.jar:/apex/com.android.art/javalib/okhttp.jar:/apex/com.android.art/javalib/bouncycastle.jar:/apex/com.android.art/javalib/apache-xml.jar:/system/framework/framework.jar:/system/framework/ext.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/ims-common.jar:/system/framework/framework-atb-backward-compatibility.jar ' +
      'SYSTEMSERVERCLASSPATH=/system/framework/com.android.location.provider.jar:/system/framework/services.jar:/system/framework/ethernet-service.jar:/apex/com.android.permission/javalib/service-permission.jar:/apex/com.android.ipsec/javalib/android.net.ipsec.ike.jar ' +
      `monkey --pct-syskeys 0 -p ${packageName} -c android.intent.category.LAUNCHER 1 || true`
    );
  }

  public static stopApp(packageName: string) {
    execute(
      `BOOTCLASSPATH=/system/framework/core.jar:/system/framework/conscrypt.jar:/system/framework/okhttp.jar:/system/framework/core-junit.jar:/system/framework/bouncycastle.jar:/system/framework/ext.jar:/system/framework/framework.jar:/system/framework/framework2.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/mms-common.jar:/system/framework/android.policy.jar:/system/framework/services.jar:/system/framework/apache-xml.jar:/system/framework/webviewchromium.jar am force-stop ${packageName}`
    );
    execute(
      `ANDROID_DATA=/data BOOTCLASSPATH=/system/framework/core-oj.jar:/system/framework/core-libart.jar:/system/framework/conscrypt.jar:/system/framework/okhttp.jar:/system/framework/core-junit.jar:/system/framework/bouncycastle.jar:/system/framework/ext.jar:/system/framework/framework.jar:/system/framework/telephony-common.jar:/system/framework/voip-common.jar:/system/framework/ims-common.jar:/system/framework/mms-common.jar:/system/framework/android.policy.jar:/system/framework/apache-xml.jar:/system/framework/org.apache.http.legacy.boot.jar am force-stop ${packageName}`
    );
  }

  /**
   * Is the process of the app alive, on top or not? Only an answer made of pids counts: with no process, or no pidof on the device,
   * execute returns an empty string or an error text, and this is false.
   */
  public static isAppRunning(packageName: string): boolean {
    const pids = (execute(`pidof ${packageName}`) || '').trim();
    return /^\d+(\s+\d+)*$/.test(pids);
  }

  public static getCurrentApp(): [string, string] {
    let result = execute('dumpsys window windows').split('mCurrentFocus');
    if (result.length < 2) {
      return ['', ''];
    }
    result = result[1].split(' ');
    if (result.length < 3) {
      return ['', ''];
    }
    result[2] = result[2].replace('}', '');
    result = result[2].split('/');

    let packageName = '';
    let activityName = '';

    if (result.length == 1) {
      packageName = result[0].trim();
    } else if (result.length > 1) {
      packageName = result[0].trim();
      activityName = result[1].trim();
    }
    return [packageName, activityName];
  }

  public static isSamsungDevice(): boolean {
    if (samsungDeviceKnown) {
      return samsungDevice;
    }
    const manufacturer = execute('getprop ro.product.manufacturer');
    samsungDevice = (manufacturer || '').toLowerCase().indexOf('samsung') !== -1;
    samsungDeviceKnown = true;
    return samsungDevice;
  }

  public static isScreenAsleep(): boolean {
    const powerInfo = execute('dumpsys power | grep getWakefulnessLocked');
    // getWakefulnessLocked()=Asleep means screen is asleep
    // getWakefulnessLocked()=Awake means screen is awake
    // getWakefulnessLocked()=Dozing means screen is dozing (also treated as asleep)
    return powerInfo.indexOf('getWakefulnessLocked()=Asleep') !== -1 || powerInfo.indexOf('getWakefulnessLocked()=Dozing') !== -1;
  }

  public static isGameBoosterLockScreen(): boolean {
    const gameBoosterInfo = execute('dumpsys window | grep -A1 "DisplayPolicyExtension" | grep -i "GameBooster"');
    if (!gameBoosterInfo || gameBoosterInfo.indexOf('exit status 1') !== -1) {
      return false;
    }
    return gameBoosterInfo.indexOf('GameBooster Lock Screen') !== -1;
  }

  public static isAppOnTop(packageName: string | string[]): boolean {
    if (Utils.isSamsungDevice()) {
      // Check if screen is asleep first
      if (Utils.isScreenAsleep()) {
        // Press wakeup to wake up the screen
        console.log('Screen is asleep, pressing WAKEUP to wake up');
        keycode('WAKEUP', 100);
        Utils.sleep(500);
      }

      // Check for GameBooster Lock Screen
      if (Utils.isGameBoosterLockScreen()) {
        console.log('GameBooster Lock Screen detected, attempting to remove gametool process');
        execute('am force-stop com.samsung.android.game.gametools');
        Utils.sleep(500);
      }
    }

    const topInfo = execute('dumpsys activity activities | grep mResumedActivity');
    // mResumedActivity: ActivityRecord{29199c5 u0 com.linecorp.LGTMTMG/com.linecorp.LGTMTM.TsumTsum t1872}
    const packageNames = Array.isArray(packageName) ? packageName : [packageName];
    for (var i = 0; i < packageNames.length; i++) {
      if (topInfo.indexOf(`${packageNames[i]}/`) !== -1) {
        return true;
      }
    }
    return false;
  }

  public static sendSlackMessage(url: string, title: string, message: string) {
    const body = {
      blocks: [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: '*' + title + '*',
          },
        },
        {
          type: 'divider',
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: message,
          },
        },
      ],
    };
    httpClient('POST', url, JSON.stringify(body), {
      'Content-Type': 'application/json',
    });
  }

  public static waitForAction(action: () => boolean, timeout: number, matchTimes: number = 1, interval = 600): boolean {
    const now = Date.now();
    let matchs = 0;
    while (Date.now() - now < timeout) {
      if (action()) {
        matchs++;
      }
      if (matchs >= matchTimes) {
        break;
      }
      Utils.sleep(interval);
    }
    if (matchs >= matchTimes) {
      return true;
    }
    return false;
  }

  public static saveScreenshotToDisk(
    folderPath: string,
    suffix: string = '',
    timestamp: boolean = true,
    img: Image = undefined,
    saveImageRoot: string = DEFAULT_REROUTER_CONFIG.saveImageRoot,
    quiet: boolean = false
  ): string {
    if (folderPath.charAt(0) === '/') {
      folderPath = folderPath.substring(1);
    }

    const fullFolderPath = `${saveImageRoot}${folderPath}`;

    // Use the same timezone handling as overrideConsole
    const timeStr = Utils.timeLabel(overrideConsole.timezoneOffsetHour);
    const [datePart, timePart] = timeStr.split(' ');
    const filename = timestamp ? `${datePart}T${timePart.replace(/:/g, '.')}_${suffix}.png` : `${suffix}.png`;
    const target = `${fullFolderPath}/${filename}`;

    const shot = img !== undefined ? img : getScreenshot();
    try {
      try {
        saveImage(shot, target);
      } catch (error: any) {
        // saveImage makes the folder itself; if it could not, make it here and save once more
        console.warn(`saveImage failed (${error.message}), make the folder ${fullFolderPath} and save again`);
        execute(`mkdir -p "${fullFolderPath}"`);
        saveImage(shot, target);
      }
    } finally {
      if (img === undefined) {
        releaseImage(shot);
      }
    }

    // quiet: the image log saves one every few seconds, it says so once in a while instead (Screen.checkAndSaveScreenshots)
    if (!quiet) {
      console.log(`Write to file: ${target}`);
    }
    return target;
  }

  public static removeOldestFilesIfExceedsLimit(
    folderPath: string,
    maxFiles: number = 100,
    maxDays: number = -1,
    saveImageRoot: string = DEFAULT_REROUTER_CONFIG.saveImageRoot
  ): void {
    try {
      if (folderPath.charAt(0) === '/') {
        folderPath = folderPath.substring(1);
      }
      const baseFolder = `${saveImageRoot}${folderPath}`;

      if (maxDays > 0) {
        // Priority 1: Use maxDays - delete entire date folders that are too old
        Utils.cleanupByDays(baseFolder, maxDays);
      } else {
        // Priority 2: Use maxFiles - keep only newest files in flat structure
        Utils.cleanupByFileCount(baseFolder, maxFiles);
      }
    } catch (error: any) {
      console.warn(`Warning in removeOldestFilesIfExceedsLimit: ${error.message}`);
    }
  }

  /**
   * A flat folder of pictures `<time>_<suffix>.png` with their thumbnails `<time>_<suffix>.jpg`: what is older than maxDays (when it is above 0) goes,
   * and then all but the newest maxFiles pictures; a thumbnail goes with its picture, and one without a picture goes too.
   */
  public static cleanupFlatFolder(folderPath: string, maxFiles: number, maxDays: number, suffix: string, saveImageRoot: string = DEFAULT_REROUTER_CONFIG.saveImageRoot): void {
    try {
      if (folderPath.charAt(0) === '/') {
        folderPath = folderPath.substring(1);
      }
      const baseFolder = `${saveImageRoot}${folderPath}`;
      if (maxDays > 0) {
        const old = execute(`find "${baseFolder}" -maxdepth 1 -type f -mtime +${maxDays} 2>/dev/null || true`).trim();
        if (old) {
          Utils.batchDelete(old.split('\n').filter(f => f.trim()));
        }
      }
      Utils.cleanupByFileCount(baseFolder, maxFiles, suffix);
    } catch (error: any) {
      console.warn(`Warning in cleanupFlatFolder: ${error.message}`);
    }
  }

  private static cleanupByDays(baseFolder: string, maxDays: number): void {
    try {
      // Use find command to get items older than maxDays (more reliable on Android)
      const findCmd = `find "${baseFolder}" -maxdepth 1 -mtime +${maxDays} ! -name stuck 2>/dev/null || true`;   // `stuck` (Screen.pinStuckScreenshot) has its own limits
      const oldItems = execute(findCmd).trim();
      if (!oldItems) return;

      const itemList = oldItems.split('\n').filter(f => f.trim() && f !== baseFolder);

      // Log what we're deleting
      for (const fullPath of itemList) {
        const itemName = fullPath.split('/').pop() || '';
        console.log(`Deleting item: ${itemName} (older than ${maxDays} days)`);
      }

      const deletedCount = Utils.batchDelete(itemList);

      if (deletedCount > 0) {
        console.log(`Cleaned up ${deletedCount} items older than ${maxDays} days`);
      }
    } catch (error: any) {
      console.warn(`Date cleanup failed: ${error.message}`);
    }
  }

  /**
   * Keep the newest maxFiles pictures of the folder. The thumbnails (`<name>.jpg` beside `<name>_log.png`... see Screen.saveLogThumbnail) are not counted, so
   * that they do not take the place of a picture; the thumbnail of a picture that is deleted goes with it, and one whose picture is not there is deleted too.
   */
  private static cleanupByFileCount(baseFolder: string, maxFiles: number, suffix: string = '_log'): void {
    try {
      // Use ls -t1 to get files sorted by time (newest first), one per line
      const sortedFiles = execute(`ls -t1 ${baseFolder} 2>/dev/null || true`).trim();
      if (!sortedFiles) return;

      // only pictures and thumbnails are counted: a folder in it (`stuck`, a day) is not a picture and is never deleted here
      const names = sortedFiles.split('\n').map(f => f.trim()).filter(f => /\.(png|jpg)$/.test(f));
      const isThumb = (name: string) => name.length > suffix.length + 4 && name.substring(name.length - suffix.length - 4) === suffix + '.jpg';
      const pictures = names.filter(name => !isThumb(name));
      // No Set and no Array.from here: the script runs in the otto interpreter (ES5), which has neither. When this used a Set the cleanup threw at every call,
      // was only warned about, and deleted nothing: the folder of a device grew to 130 000 files and `ls -t1` of it took 20 s. Plain objects keyed by name do the same.
      const thumbOf = (name: string) => name.replace(/\.png$/, '.jpg');
      const keep: { [name: string]: boolean } = {};
      const keptThumbs: { [name: string]: boolean } = {};
      const stay = pictures.slice(0, maxFiles);
      for (let i = 0; i < stay.length; i++) {
        keep[stay[i]] = true;
        keptThumbs[thumbOf(stay[i])] = true;
      }

      // the pictures that are too many, and every thumbnail that is not the thumbnail of a picture that stays
      const filesToDelete = names
        .filter(name => (isThumb(name) ? !keptThumbs[name] : !keep[name]))
        .map(name => `${baseFolder}/${name}`);
      if (filesToDelete.length === 0) return;

      // Batch delete files/folders for better performance
      const deletedCount = Utils.batchDelete(filesToDelete);

      if (deletedCount > 0) {
        console.log(`Deleted ${deletedCount} oldest items, keeping newest ${maxFiles} items`);
      }
    } catch (error: any) {
      console.warn(`File cleanup failed: ${error.message}`);
    }
  }

  private static batchDelete(itemList: string[]): number {
    if (itemList.length === 0) return 0;

    let deletedCount = 0;
    const batchSize = 100; // Limit to 100 items per batch to avoid command length issues

    // Process items in batches of 100
    for (let i = 0; i < itemList.length; i += batchSize) {
      const batch = itemList.slice(i, i + batchSize);
      const fileListCmd = batch.map(f => `"${f}"`).join(' ');

      try {
        execute(`rm -rf ${fileListCmd}`);
        deletedCount += batch.length;
        console.log(`Batch deleted ${batch.length} items (${deletedCount}/${itemList.length})`);
      } catch (e) {
        console.warn(`Failed to delete batch of ${batch.length} items`);
      }
    }

    return deletedCount;
  }
}
