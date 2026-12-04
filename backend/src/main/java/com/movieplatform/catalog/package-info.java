/** Business module. Only root-package types are public contracts; nested packages are internal. */
@org.springframework.modulith.ApplicationModule(allowedDependencies = {"search", "jobs", "shared"})
package com.movieplatform.catalog;
