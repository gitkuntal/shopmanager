resource "azurerm_mysql_flexible_server" "mysql" {
  name                = var.mysql_server_name
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location

  administrator_login    = var.mysql_admin_username
  administrator_password = var.mysql_admin_password

  version  = "8.0.21"
  sku_name = "B_Standard_B1ms"

  backup_retention_days        = 7
  geo_redundant_backup_enabled = false

  public_network_access = "Enabled"

  storage {
    size_gb = 20
  }

  tags = {
    Project = "JewelLedger"
  }
}

resource "azurerm_mysql_flexible_database" "db" {
  name                = "shopmanager"
  resource_group_name = azurerm_resource_group.rg.name
  server_name         = azurerm_mysql_flexible_server.mysql.name
  charset             = "utf8mb4"
  collation           = "utf8mb4_unicode_ci"
}

# Allow your development PC to connect.
resource "azurerm_mysql_flexible_server_firewall_rule" "client" {
  name                = "allow-development-pc"
  resource_group_name = azurerm_resource_group.rg.name
  server_name         = azurerm_mysql_flexible_server.mysql.name

  start_ip_address = var.client_ip
  end_ip_address   = var.client_ip
}
