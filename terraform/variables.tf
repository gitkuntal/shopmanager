variable "subscription_id" {
  description = "Azure subscription ID"
  type        = string
}

variable "location" {
  description = "Azure deployment region"
  type        = string
  default     = "Central India"
}

variable "resource_group_name" {
  type    = string
  default = "rg-jewelledger-prod"
}

variable "app_name" {
  description = "Globally unique App Service name"
  type        = string
}

variable "storage_account_name" {
  description = "Globally unique lowercase storage account name"
  type        = string
}

variable "mysql_server_name" {
  description = "Globally unique MySQL server name"
  type        = string
}

variable "mysql_admin_username" {
  type    = string
  default = "jeweladmin"
}

variable "mysql_admin_password" {
  type      = string
  sensitive = true
}

variable "client_ip" {
  description = "Your public IPv4 address for MySQL access"
  type        = string
}

variable "app_outbound_ips" {
  description = "App Service outbound IPv4 addresses allowed to access MySQL; populate from the app_outbound_ips output after the initial apply"
  type        = set(string)
  default     = []
}

variable "app_settings" {
  description = "Additional application environment settings"
  type        = map(string)
  default     = {}
  sensitive   = true
}


variable "mysql_app_username" {
  type    = string
  default = "jewelapp"
}

variable "mysql_app_password" {
  type      = string
  sensitive = true
}

variable "superadmin_username" {
  type    = string
  default = "superadmin"
}

variable "superadmin_password" {
  type      = string
  sensitive = true
}