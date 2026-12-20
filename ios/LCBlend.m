#import <Lynx/LynxPropsProcessor.h>
#import <Lynx/LynxBackgroundManager.h>
#import <Lynx/LynxUIView.h>

/// `mix-blend-mode`: the element and what it holds, composited with what lies behind it by a CSS blend mode.
@interface LCBlend : LynxUIView
@property(nonatomic, copy, nullable) NSString *filterName;
@end

@implementation LCBlend

/// CSS names as Core Animation's compositing filters name them (`hard-light` as `hardLightBlendMode`).
static NSString *CompositingFilter(NSString *mode) {
  if (mode.length == 0 || [mode isEqualToString:@"normal"]) return nil;
  NSMutableString *name = [NSMutableString string];
  for (NSString *part in [mode componentsSeparatedByString:@"-"]) {
    [name appendString:name.length ? part.capitalizedString : part];
  }
  return [name stringByAppendingString:@"BlendMode"];
}

LYNX_PROP_SETTER("mode", setMode, NSString *) {
  self.filterName = requestReset ? nil : CompositingFilter(value);
  [self applyFilter];
}

/// Lynx paints a background and its picture in layers of their own beside the view's, so each takes the blend.
- (void)applyFilter {
  self.backgroundManager.backgroundLayer.compositingFilter = self.filterName;
  self.backgroundManager.borderLayer.compositingFilter = self.filterName;
  self.view.layer.compositingFilter = self.filterName;
  for (CALayer *layer in self.view.layer.sublayers) layer.compositingFilter = self.filterName;
}

- (void)layoutDidFinished {
  [super layoutDidFinished];
  [self applyFilter];
}
@end
