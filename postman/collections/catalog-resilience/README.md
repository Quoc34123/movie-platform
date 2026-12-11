# Catalog contention

Run only with the isolated fixture harness, which holds the matching Redis fill
lease, executes the saved 503 check, releases the fixture and checks ordinary
Catalog reads plus Redis outage/recovery:

```powershell
.\tests\resilience\Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/catalog-resilience
```

Requires a freshly packaged backend, Docker and Postman CLI. The harness owns
temporary loopback services and removes only its own containers/processes.
This is a single packaged API check, not a two-process load measurement.
