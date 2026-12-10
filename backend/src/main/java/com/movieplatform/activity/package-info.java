/** Business module. Only root-package types are public contracts; nested packages are internal. */
@org.springframework.modulith.ApplicationModule(allowedDependencies = {"identity", "catalog", "playback", "jobs", "shared"})
package com.movieplatform.activity;
