/** Business module. Only root-package types are public contracts; nested packages are internal. */
@org.springframework.modulith.ApplicationModule(allowedDependencies = {"identity", "billing", "catalog", "media", "shared"})
package com.movieplatform.playback;
