// The proxy of an App that turtle launches on an iOS simulator (net-no-app-change). A simulator
// shares the Mac's network and has no proxy of its own: turtle has the App load this library as it
// starts, DYLD_INSERT_LIBRARIES, and it gives the URLSessions of that process the proxy TURTLE_PROXY
// names, host:port, which is the simulator's own tunnel. The App needs no code for it, and one that
// sets a proxy on a configuration itself keeps its own. It touches nothing outside the process, and
// does nothing without TURTLE_PROXY. turtle compiles it on the Mac that runs the simulator
// (src/engine/ios-net.ts).
#import <Foundation/Foundation.h>
#import <objc/runtime.h>

/** TURTLE_PROXY as a configuration's connectionProxyDictionary; nil where it is no host:port */
static NSDictionary *ProxyOfEnvironment(void) {
  const char *value = getenv("TURTLE_PROXY");
  NSString *said = value == NULL ? nil : [NSString stringWithUTF8String:value];
  NSRange colon = [said rangeOfString:@":" options:NSBackwardsSearch];
  if (said == nil || colon.location == NSNotFound) return nil;
  NSString *host = [said substringToIndex:colon.location];
  NSNumber *port = @([said substringFromIndex:colon.location + 1].integerValue);
  return @{
    @"HTTPEnable" : @1, @"HTTPProxy" : host, @"HTTPPort" : port,
    @"HTTPSEnable" : @1, @"HTTPSProxy" : host, @"HTTPSPort" : port,
  };
}

/** Has a class method of NSURLSessionConfiguration that makes one give it the proxy */
static void GiveProxy(SEL name, NSDictionary *proxy) {
  Method method = class_getClassMethod(NSURLSessionConfiguration.class, name);
  NSURLSessionConfiguration *(*made)(id, SEL) = (void *)method_getImplementation(method);
  method_setImplementation(method, imp_implementationWithBlock(^(id self) {
    NSURLSessionConfiguration *configuration = made(self, name);
    configuration.connectionProxyDictionary = proxy;
    return configuration;
  }));
}

/** What URLSession.shared is in its place: its own configuration neither of the two makes */
static NSURLSession *shared;

/** Keeps a method that invalidates a session from doing it to `shared`, marked as the shared one or
 *  not: on URLSession.shared it has no effect, and an App that calls it there goes on using it */
static void KeepShared(SEL name) {
  Method method = class_getInstanceMethod(object_getClass(shared), name);
  void (*invalidate)(id, SEL) = (void *)method_getImplementation(method);
  method_setImplementation(method, imp_implementationWithBlock(^(NSURLSession *self) {
    if (self != shared) invalidate(self, name);
  }));
}

/** Marks a session as the shared one, as the system marks its own: the only one that asks the
 *  classes an App registers with URLProtocol.registerClass. The mark is private: a system with none
 *  by this name leaves the session as it is, which passes those classes over */
static void MarkShared(NSURLSession *session) {
  Ivar mark = class_getInstanceVariable(object_getClass(session), "_isSharedSession_ivar");
  const char *type = mark == NULL ? NULL : ivar_getTypeEncoding(mark);
  if (type == NULL || strcmp(type, @encode(BOOL)) != 0) return;
  *(BOOL *)((char *)(__bridge void *)session + ivar_getOffset(mark)) = YES;
}

__attribute__((constructor)) static void TurtleProxy(void) {
  NSDictionary *proxy = ProxyOfEnvironment();
  if (proxy == nil) return;
  GiveProxy(@selector(defaultSessionConfiguration), proxy);
  GiveProxy(@selector(ephemeralSessionConfiguration), proxy);
  Method method = class_getClassMethod(NSURLSession.class, @selector(sharedSession));
  method_setImplementation(method, imp_implementationWithBlock(^(__unused id self) {
    static dispatch_once_t once;
    dispatch_once(&once, ^{
      shared = [NSURLSession
          sessionWithConfiguration:NSURLSessionConfiguration.defaultSessionConfiguration];
      MarkShared(shared);
      KeepShared(@selector(invalidateAndCancel));
      KeepShared(@selector(finishTasksAndInvalidate));
    });
    return shared;
  }));
}
