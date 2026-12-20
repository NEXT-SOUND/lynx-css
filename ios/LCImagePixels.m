#import "LCImagePixels.h"
#import <UIKit/UIKit.h>

/// Decoded pictures kept by their address; a canvas reads a few, often the same one again.
static NSCache<NSString *, UIImage *> *Pictures(void) {
  static NSCache *pictures;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    pictures = [NSCache new];
    pictures.countLimit = 32;
  });
  return pictures;
}

@implementation LCImagePixels

+ (NSString *)name {
  return @"ImagePixels";
}

+ (NSDictionary<NSString *, NSString *> *)methodLookup {
  return @{
    @"load" : NSStringFromSelector(@selector(load:callback:)),
    @"read" : NSStringFromSelector(@selector(read:height:draws:region:)),
  };
}

/// Decodes the picture at `address` and answers with its size, or with nothing when it cannot be read.
- (void)load:(NSString *)address callback:(void (^)(id))callback {
  UIImage *known = [Pictures() objectForKey:address];
  if (known) return callback(@{@"width" : @(known.size.width * known.scale), @"height" : @(known.size.height * known.scale)});
  NSURL *url = [NSURL URLWithString:address];
  if (!url) return callback(nil);
  [[NSURLSession.sharedSession dataTaskWithURL:url completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
    UIImage *picture = data ? [UIImage imageWithData:data] : nil;
    if (!picture) return callback(nil);
    [Pictures() setObject:picture forKey:address];
    callback(@{@"width" : @(picture.size.width * picture.scale), @"height" : @(picture.size.height * picture.scale)});
  }] resume];
}

/// A `width` by `height` canvas with each draw `[address, sx, sy, sw, sh, dx, dy, dw, dh]` painted in order, as the RGBA
/// bytes of `region` (`[x, y, w, h]`), the same layout `getImageData` gives.
- (NSArray<NSNumber *> *)read:(double)width height:(double)height draws:(NSArray<NSArray *> *)draws region:(NSArray<NSNumber *> *)region {
  size_t w = region[2].unsignedIntegerValue, h = region[3].unsignedIntegerValue;
  if (!w || !h) return @[];
  NSMutableData *bytes = [NSMutableData dataWithLength:w * h * 4];
  CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef context = CGBitmapContextCreate(bytes.mutableBytes, w, h, 8, w * 4, space, kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
  CGColorSpaceRelease(space);
  // Canvas space runs down from the top; the bitmap's runs up, and only the region is kept.
  CGContextTranslateCTM(context, -region[0].doubleValue, h + region[1].doubleValue);
  CGContextScaleCTM(context, 1, -1);
  CGContextSetInterpolationQuality(context, kCGInterpolationHigh);
  for (NSArray *draw in draws) {
    UIImage *picture = [Pictures() objectForKey:draw[0]];
    if (!picture.CGImage) continue;
    CGRect source = CGRectMake([draw[1] doubleValue], [draw[2] doubleValue], [draw[3] doubleValue], [draw[4] doubleValue]);
    CGImageRef part = CGImageCreateWithImageInRect(picture.CGImage, source);
    if (!part) continue;
    CGRect place = CGRectMake([draw[5] doubleValue], [draw[6] doubleValue], [draw[7] doubleValue], [draw[8] doubleValue]);
    CGContextSaveGState(context);
    CGContextTranslateCTM(context, 0, CGRectGetMaxY(place) + CGRectGetMinY(place));
    CGContextScaleCTM(context, 1, -1);
    CGContextDrawImage(context, place, part);
    CGContextRestoreGState(context);
    CGImageRelease(part);
  }
  CGContextRelease(context);
  const uint8_t *raw = bytes.bytes;
  NSMutableArray<NSNumber *> *result = [NSMutableArray arrayWithCapacity:w * h * 4];
  for (size_t index = 0; index < w * h; index++) {
    const uint8_t *pixel = raw + index * 4;
    uint8_t alpha = pixel[3];
    // getImageData answers straight colour, the bitmap holds it premultiplied.
    for (int channel = 0; channel < 3; channel++) [result addObject:@(alpha ? MIN(255, pixel[channel] * 255 / alpha) : 0)];
    [result addObject:@(alpha)];
  }
  return result;
}

@end
