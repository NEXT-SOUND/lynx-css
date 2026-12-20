#import <Lynx/LynxPropsProcessor.h>
#import <Lynx/LynxUI.h>
#import <UIKit/UIKit.h>

/// The CSS radius that UIKit's plain blur reaches when its effect runs in full.
static const CGFloat kFullEffectRadius = 30;

/// `backdrop-filter: blur()`: what lies behind the element, blurred by a radius in points. UIKit's blur effect is run
/// part of the way by a paused animator, the public way to blur by less than the full effect.
@interface LCBackdropBlurView : UIVisualEffectView
@property(nonatomic) UIViewPropertyAnimator *animator;
@property(nonatomic) CGFloat radius;
@end

@implementation LCBackdropBlurView
- (void)applyRadius {
  [self.animator stopAnimation:YES];
  self.effect = nil;
  if (self.radius <= 0) return;
  __weak LCBackdropBlurView *weakSelf = self;
  self.animator = [[UIViewPropertyAnimator alloc] initWithDuration:1 curve:UIViewAnimationCurveLinear animations:^{
    weakSelf.effect = [UIBlurEffect effectWithStyle:UIBlurEffectStyleRegular];
  }];
  self.animator.pausesOnCompletion = YES;
  self.animator.fractionComplete = MIN(1, self.radius / kFullEffectRadius);
  [self setNeedsLayout];
}

/// CSS blurs only: the effect's own tint and its lighter or darker wash go, and its blurred backdrop stays.
- (void)layoutSubviews {
  [super layoutSubviews];
  for (UIView *part in self.subviews) {
    if (part != self.contentView && ![NSStringFromClass(part.class) containsString:@"Backdrop"]) part.hidden = YES;
  }
}
- (void)didMoveToWindow {
  [super didMoveToWindow];
  if (self.window) [self applyRadius];
}
- (void)dealloc {
  [_animator stopAnimation:YES];
}
@end

@interface LCBackdropBlur : LynxUI <LCBackdropBlurView *>
@property(nonatomic, copy, nullable) NSString *fadeDirection;
@property(nonatomic, copy, nullable) NSArray *fadeStops;
@end

@implementation LCBackdropBlur

- (LCBackdropBlurView *)createView {
  LCBackdropBlurView *view = [[LCBackdropBlurView alloc] initWithEffect:nil];
  view.userInteractionEnabled = NO;
  return view;
}

/// A straight fade over the blur, as `mask-image: linear-gradient()` gives it: which way it runs, and its stops as
/// `[place, alpha, ...]`.
LYNX_PROP_SETTER("fade-direction", setFadeDirection, NSString *) {
  self.fadeDirection = requestReset ? nil : value;
  [self applyFade];
}

LYNX_PROP_SETTER("fade-stops", setFadeStops, NSArray *) {
  self.fadeStops = requestReset ? nil : value;
  [self applyFade];
}

- (void)applyFade {
  if (self.fadeStops.count < 4) {
    self.view.maskView = nil;
    return;
  }
  UIView *mask = self.view.maskView ?: [[UIView alloc] initWithFrame:self.view.bounds];
  mask.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  CAGradientLayer *gradient = mask.layer.sublayers.firstObject ? (CAGradientLayer *)mask.layer.sublayers.firstObject : [CAGradientLayer layer];
  NSMutableArray *colors = [NSMutableArray array];
  NSMutableArray *places = [NSMutableArray array];
  for (NSUInteger index = 0; index + 1 < self.fadeStops.count; index += 2) {
    [places addObject:self.fadeStops[index]];
    [colors addObject:(id)[UIColor colorWithWhite:0 alpha:[self.fadeStops[index + 1] doubleValue]].CGColor];
  }
  gradient.colors = colors;
  gradient.locations = places;
  NSDictionary<NSString *, NSArray<NSValue *> *> *ends = @{
    @"down" : @[ @(CGPointMake(0.5, 0)), @(CGPointMake(0.5, 1)) ],
    @"up" : @[ @(CGPointMake(0.5, 1)), @(CGPointMake(0.5, 0)) ],
    @"right" : @[ @(CGPointMake(0, 0.5)), @(CGPointMake(1, 0.5)) ],
    @"left" : @[ @(CGPointMake(1, 0.5)), @(CGPointMake(0, 0.5)) ],
  };
  NSArray<NSValue *> *line = ends[self.fadeDirection ?: @"down"] ?: ends[@"down"];
  gradient.startPoint = line[0].CGPointValue;
  gradient.endPoint = line[1].CGPointValue;
  gradient.frame = mask.bounds;
  if (!gradient.superlayer) [mask.layer addSublayer:gradient];
  self.view.maskView = mask;
}

- (void)layoutDidFinished {
  [super layoutDidFinished];
  self.view.maskView.frame = self.view.bounds;
  self.view.maskView.layer.sublayers.firstObject.frame = self.view.bounds;
}

LYNX_PROP_SETTER("radius", setRadius, CGFloat) {
  self.view.radius = requestReset ? 0 : value;
  [self.view applyRadius];
}
@end
