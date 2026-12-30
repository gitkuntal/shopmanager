resource "azurerm_resource_group" "rg" {
  name     = var.resource_group_name
  location = var.location

  tags = {
    Project     = "JewelLedger"
    Environment = "Production"
    ManagedBy   = "Terraform"
  }
}

resource "random_string" "suffix" {
  length  = 4
  special = false
  upper   = false
}
