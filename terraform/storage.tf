resource "azurerm_storage_account" "storage" {
  name                     = var.storage_account_name
  resource_group_name      = azurerm_resource_group.rg.name
  location                 = azurerm_resource_group.rg.location
  account_tier             = "Standard"
  account_replication_type = "LRS"

  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false

  tags = {
    Project = "JewelLedger"
  }
}

resource "azurerm_storage_container" "logos" {
  name                  = "shop-logos"
  storage_account_id    = azurerm_storage_account.storage.id
  container_access_type = "private"
}