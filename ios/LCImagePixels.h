#import <Foundation/Foundation.h>
#import <Lynx/LynxModule.h>

NS_ASSUME_NONNULL_BEGIN

/// The pixels of pictures, for a canvas's `drawImage` and `getImageData`: `load` decodes a picture once, `read` paints
/// what was drawn on a canvas and returns its RGBA bytes.
@interface LCImagePixels : NSObject <LynxModule>
@end

NS_ASSUME_NONNULL_END
