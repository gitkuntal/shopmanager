output "resource_group" {
  value = azurerm_resource_group.rg.name
}

output "app_service_name" {
  value = azurerm_linux_web_app.app.name
}

output "app_url" {
  value = "https://${azurerm_linux_web_app.app.default_hostname}"
}

output "app_outbound_ips" {
  description = "Outbound IPv4 addresses assigned to the App Service"
  value       = split(",", azurerm_linux_web_app.app.outbound_ip_addresses)
}

output "mysql_host" {
  value = azurerm_mysql_flexible_server.mysql.fqdn
}

output "mysql_database" {
  value = azurerm_mysql_flexible_database.db.name
}

output "storage_account" {
  value = azurerm_storage_account.storage.name
}