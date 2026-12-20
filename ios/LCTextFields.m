#import <Lynx/LynxPropsProcessor.h>
#import <XElement/LynxUIInput.h>
#import <XElement/LynxUITextArea.h>

/// HTML's `autocapitalize` and `autocorrect`, which the web's fields set and Lynx's do not take.
static void ApplyAutocapitalize(id<UITextInputTraits> field, NSString *value) {
  NSDictionary<NSString *, NSNumber *> *types = @{
    @"none" : @(UITextAutocapitalizationTypeNone), @"off" : @(UITextAutocapitalizationTypeNone),
    @"sentences" : @(UITextAutocapitalizationTypeSentences), @"on" : @(UITextAutocapitalizationTypeSentences),
    @"words" : @(UITextAutocapitalizationTypeWords), @"characters" : @(UITextAutocapitalizationTypeAllCharacters),
  };
  NSNumber *type = types[value.lowercaseString];
  if ([field respondsToSelector:@selector(setAutocapitalizationType:)]) {
    [(id)field setAutocapitalizationType:type ? type.integerValue : UITextAutocapitalizationTypeSentences];
  }
}

/// A one-line field that takes `autocapitalize`.
@interface LCInput : LynxUIInput
@end

@implementation LCInput
LYNX_PROP_SETTER("autocapitalize", autocapitalize, NSString *) {
  ApplyAutocapitalize(self.view, value);
}
@end

/// A text area that takes `autocapitalize`.
@interface LCTextArea : LynxUITextArea
@end

@implementation LCTextArea
LYNX_PROP_SETTER("autocapitalize", autocapitalize, NSString *) {
  ApplyAutocapitalize(self.view, value);
}
@end
