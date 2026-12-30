terraform {
  required_version = ">= 1.6.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }

    random = {
      source  = "hashicorp/random"
      version = "~> 3.0"
    }
  }

  backend "azurerm" {
    resource_group_name  = "rg-jewelledger-prod"
    storage_account_name = "jewelledgerunique123"
    container_name       = "tfstate"
    key                  = "jewelledger-prod.tfstate"
    use_oidc             = true
    use_azuread_auth     = true
  }

}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
}
