resource "azurerm_service_plan" "plan" {
  name                = "asp-jewelledger-prod"
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location

  os_type  = "Linux"
  sku_name = "B1"

  tags = {
    Project = "JewelLedger"
  }
}

resource "azurerm_linux_web_app" "app" {
  name                = var.app_name
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location

  service_plan_id = azurerm_service_plan.plan.id

  https_only = true

  site_config {
    always_on = true

    minimum_tls_version = "1.2"

    application_stack {
      node_version = "22-lts"
    }

    app_command_line = "npm start"
  }

  app_settings = merge(
    {
      NODE_ENV                 = "production"
      PORT                     = "8080"
      WEBSITE_RUN_FROM_PACKAGE = "1"

      # MySQL configuration
      MYSQL_HOST     = azurerm_mysql_flexible_server.mysql.fqdn
      MYSQL_PORT     = "3306"
      MYSQL_DATABASE = azurerm_mysql_flexible_database.db.name
      MYSQL_USER     = var.mysql_app_username
      MYSQL_PASSWORD = var.mysql_app_password

      # Superadmin configuration
      SUPERADMIN_USERNAME = var.superadmin_username
      SUPERADMIN_PASSWORD = var.superadmin_password

      # Metal rates API
      METAL_RATES_URL     = "https://api.gold-api.com/price"
      METAL_RATES_API_KEY = ""
    },
    var.app_settings
  )

  identity {
    type = "SystemAssigned"
  }

  tags = {
    Project = "JewelLedger"
  }
}

# App Service outbound IPs are supplied as an input after the web app exists,
# so Terraform knows the firewall rule instance keys during planning.
resource "azurerm_mysql_flexible_server_firewall_rule" "app" {
  for_each = var.app_outbound_ips

  name                = "allow-app-${replace(each.value, ".", "-")}"
  resource_group_name = azurerm_resource_group.rg.name
  server_name         = azurerm_mysql_flexible_server.mysql.name

  start_ip_address = each.value
  end_ip_address   = each.value
}