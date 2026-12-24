---
name: catalog-item-generation
version: 1.1.0
description: Generate catalog items from natural language descriptions including variables, workflows, and approvals. Use when someone describes a new request form or catalog offering in plain language.
author: Happy Technologies LLC
tags: [catalog, item-generation, service-catalog, variables, workflows, approval, automation]
platforms: [claude-code, claude-desktop, chatgpt, cursor, any]
tools:
  mcp:
    - SN-Query-Table
    - SN-Create-Record
    - SN-Update-Record
    - SN-Natural-Language-Search
    - SN-Discover-Table-Schema
    - SN-Batch-Create
    - SN-Catalog-Get-Item
  rest:
    - /api/now/table/sc_cat_item
    - /api/now/table/sc_category
    - /api/now/table/sc_cat_item_category
    - /api/now/table/item_option_new
    - /api/now/table/question_choice
    - /api/sn_sc/servicecatalog/items
  native:
    - Bash
complexity: intermediate
estimated_time: 15-40 minutes
---

# Catalog Item Generation

## Overview

This skill enables the generation of complete service catalog items from natural language descriptions. It covers:

- Creating catalog items in `sc_cat_item` with all required fields from plain-text descriptions
- Generating catalog variables (questions/fields) in `item_option_new` based on item requirements
- Assigning items to categories via `sc_category` and `sc_cat_item_category`
- Attaching the flow or workflow that handles approvals and fulfillment
- Setting up variable sets, UI policies, and client scripts for dynamic form behavior
- Publishing items to specific catalogs and categories for end-user access

**When to use:** When service owners describe a new catalog offering in plain language and need it translated into a fully configured ServiceNow catalog item with variables, approvals, and fulfillment rules.

**Value proposition:** Reduces catalog item creation time from hours to minutes, ensures consistent variable naming and configuration, and applies organizational standards for approvals and fulfillment automatically.

## Prerequisites

- **Plugins:** `com.glideapp.servicecatalog` (Service Catalog)
- **Roles:** `catalog_admin`, `catalog_manager`, or `admin`
- **Access:** Read/write access to `sc_cat_item`, `sc_category`, `sc_cat_item_category`, `item_option_new`, and workflow tables
- **Knowledge:** Understanding of your organization's catalog structure, approval policies, and fulfillment groups

## Procedure

### Step 1: Analyze the Natural Language Description

Parse the user's description to identify the catalog item components:

| Component | What to Extract | Example |
|-----------|----------------|---------|
| Item name | Short, descriptive title | "New Laptop Request" |
| Description | Detailed explanation of the offering | "Request a new laptop with specifications" |
| Category | Where it belongs in the catalog | "Hardware Requests" |
| Variables | Questions/fields for the requester | Model, RAM, storage, business justification |
| Approvals | Who must approve | Manager, IT Director for >$2000 |
| Fulfillment | Who fulfills the request | "Hardware Team" assignment group |
| Pricing | Cost or pricing model | $1200 base, variable by model |

### Step 2: Find or Create the Target Category

Query existing categories to place the item correctly.

**Using MCP (Claude Code/Desktop):**
```
Tool: SN-Query-Table
Parameters:
  table_name: sc_category
  query: active=true^titleLIKEHardware
  fields: sys_id,title,description,parent,sc_catalog,active,icon
  limit: 10
```

**Using REST API:**
```bash
GET /api/now/table/sc_category?sysparm_query=active=true^titleLIKEHardware&sysparm_fields=sys_id,title,description,parent,sc_catalog,active,icon&sysparm_limit=10&sysparm_display_value=true
```

**Create a new category if needed:**
```
Tool: SN-Create-Record
Parameters:
  table_name: sc_category
  data:
    title: "Hardware Requests"
    description: "Request new hardware including laptops, monitors, peripherals, and accessories"
    sc_catalog: [catalog_sys_id]
    parent: [parent_category_sys_id]
    active: true
    icon: "hardware-laptop"
```

### Step 3: Create the Catalog Item

Generate the catalog item record with all core fields.

**Using MCP:**
```
Tool: SN-Create-Record
Parameters:
  table_name: sc_cat_item
  data:
    name: "New Laptop Request"
    short_description: "Request a new laptop with your preferred specifications"
    description: |
      Use this form to request a new laptop computer. Select your preferred model,
      specifications, and provide business justification. Requests over $2,000 require
      IT Director approval.

      **Included with all laptops:**
      - Standard software image
      - 3-year warranty
      - Docking station and power adapter

      **Expected delivery:** 5-10 business days after approval
    category: [category_sys_id]
    sc_catalogs: [catalog_sys_id]
    active: true
    availability: on_desktop
    type: item
    group: [hardware_team_sys_id]  # Fulfillment group
    delivery_time: "7 00:00:00"  # duration: 7 days
    price: 1200
    recurring_price: 0
    order: 100
    icon: "hardware-laptop"
    mandatory_attachment: false
```

**Using REST API:**
```bash
POST /api/now/table/sc_cat_item
Content-Type: application/json

{
  "name": "New Laptop Request",
  "short_description": "Request a new laptop with your preferred specifications",
  "description": "Use this form to request a new laptop computer...",
  "category": "[category_sys_id]",
  "sc_catalogs": "[catalog_sys_id]",
  "active": "true",
  "type": "item",
  "group": "[hardware_team_sys_id]",
  "price": "1200",
  "order": "100"
}
```

### Step 4: Generate Catalog Variables

Create the form variables (questions) that requesters will fill out.

**Using MCP:**
```
Tool: SN-Create-Record
Parameters:
  table_name: item_option_new
  data:
    cat_item: [cat_item_sys_id]
    name: "laptop_model"
    question_text: "Laptop Model"
    type: 3
    default_value: "standard"
    mandatory: true
    order: 100
    tooltip: "Select the laptop model that best fits your work requirements"
```

**Variable types reference:**

| Type Code | Type Name | Use Case |
|-----------|-----------|----------|
| 1 | Yes/No | Boolean selections |
| 2 | Multi Line Text | Long descriptions, justifications |
| 3 | Multiple Choice | Radio buttons, one selection |
| 5 | Select Box | Dropdown, one selection |
| 6 | Single Line Text | Short text input |
| 7 | CheckBox | Toggle options |
| 8 | Reference | Link to another table record |
| 9 | Date | Date picker |
| 10 | Date/Time | Date and time picker |
| 14 | Custom | Macro or widget content |
| 21 | List Collector | Multi-reference selection |
| 25 | Masked | Sensitive input |

**Create multiple variables and their choices in one call:**
```
Tool: SN-Batch-Create
Parameters:
  operations:
    - table: item_option_new
      save_as: laptop_model
      data: {cat_item: "[cat_item_sys_id]", name: "laptop_model", question_text: "Laptop Model", type: 3, mandatory: true, order: 100}
    - table: item_option_new
      data: {cat_item: "[cat_item_sys_id]", name: "business_justification", question_text: "Business Justification", type: 2, mandatory: true, order: 200}
    - table: item_option_new
      data: {cat_item: "[cat_item_sys_id]", name: "needed_by_date", question_text: "Date Needed By", type: 9, mandatory: false, order: 300}
    - table: item_option_new
      data: {cat_item: "[cat_item_sys_id]", name: "replace_existing", question_text: "Is this replacing an existing laptop?", type: 1, mandatory: true, order: 400, default_value: "No"}
    - table: question_choice
      data: {question: "${laptop_model}", text: "Standard (Dell Latitude 5540)", value: "standard", misc: 1200, order: 100}
    - table: question_choice
      data: {question: "${laptop_model}", text: "Developer (MacBook Pro 14)", value: "developer", misc: 2400, order: 200}
```

`question_choice.misc` is the choice's price. A call takes at most 100 operations and removes what it created if one fails.

### Step 5: Configure Approvals

Approvals for a catalog request are steps in the flow or workflow that fulfills the item. Find an existing one that matches the approval requirement:

**Using MCP:**
```
Tool: SN-Query-Table
Parameters:
  table_name: sys_hub_flow
  query: active=true^nameLIKEapproval
  fields: sys_id,name,description
  limit: 20
```

Attach it to the item (use `workflow` instead for a legacy `wf_workflow` workflow):

```
Tool: SN-Update-Record
Parameters:
  table_name: sc_cat_item
  sys_id: [cat_item_sys_id]
  data:
    flow_designer_flow: [flow_sys_id]
```

If none fits (for example, "Director approval above $2,000"), the flow has to be built in Workflow Studio / Flow Designer.

### Step 6: Link Item to Category

Create the item-to-category association for catalog navigation.

**Using MCP:**
```
Tool: SN-Create-Record
Parameters:
  table_name: sc_cat_item_category
  data:
    sc_cat_item: [cat_item_sys_id]
    sc_category: [category_sys_id]
```

**Using REST API:**
```bash
POST /api/now/table/sc_cat_item_category
Content-Type: application/json

{
  "sc_cat_item": "[cat_item_sys_id]",
  "sc_category": "[category_sys_id]"
}
```

### Step 7: Validate and Activate

Verify the complete item configuration before publishing.

**Using MCP:**
```
Tool: SN-Catalog-Get-Item
Parameters:
  sys_id: [cat_item_sys_id]
```
Check every variable's `type_code`, `mandatory`, and `choices`. Variables that belong to a variable set can be missing from `variables`; query `item_option_new` by `variable_set` for those.

**Check the item in the catalog API:**
```bash
GET /api/sn_sc/servicecatalog/items/[cat_item_sys_id]?sysparm_display_value=true
```

**Activate the item:**
```
Tool: SN-Update-Record
Parameters:
  table_name: sc_cat_item
  sys_id: [cat_item_sys_id]
  data:
    active: true
    visible_standalone: true
```

## Tool Usage

### MCP Tools Reference

| Tool | When to Use |
|------|-------------|
| `SN-Query-Table` | Query existing categories, items, variables, and flows |
| `SN-Create-Record` | Create new items and categories |
| `SN-Update-Record` | Activate items, update configurations |
| `SN-Natural-Language-Search` | Find existing similar items or categories by description |
| `SN-Discover-Table-Schema` | Explore field definitions for catalog tables |
| `SN-Batch-Create` | Create variables and choices together |
| `SN-Catalog-Get-Item` | Check the finished form |

### REST API Reference

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/now/table/sc_cat_item` | GET/POST/PATCH | Manage catalog items |
| `/api/now/table/sc_category` | GET/POST | Manage catalog categories |
| `/api/now/table/sc_cat_item_category` | POST | Link items to categories |
| `/api/now/table/item_option_new` | GET/POST | Create and query catalog variables |
| `/api/now/table/question_choice` | POST | Add choices to multiple-choice variables |
| `/api/sn_sc/servicecatalog/items` | GET | Validate items via the Service Catalog API |

## Best Practices

- **Consistent naming:** Use a naming convention for variable names (snake_case) and question text (Title Case) across all items
- **Mandatory justification:** Always include a business justification variable for items above a cost threshold
- **Limit variable count:** Keep forms under 12 variables; use variable sets to group related fields
- **Set default values:** Pre-populate common selections to reduce requester effort
- **Use reference variables:** Link to existing tables (e.g., `cmn_location` for office location) instead of free text
- **Test before publishing:** Validate the item in a non-production catalog or with `active=false` before making it visible
- **Document fulfillment:** Include clear fulfillment instructions in the item description for the assignment group
- **Version catalog items:** Use the item's `meta` field or work notes to track configuration changes over time

## Troubleshooting

### Variables Not Appearing on Item Form

**Cause:** Variable `cat_item` reference does not match the item sys_id, or the variable is inactive
**Solution:** Query `item_option_new` with `cat_item=[sys_id]` to verify the association. Check `active=true` on each variable.

### Item Not Visible in Catalog

**Cause:** Item is inactive, not linked to a catalog, or the user lacks the required role/group to see it
**Solution:** Verify `active=true`, `sc_catalogs` is set, and check `sc_cat_item_user_criteria_mtom` and `sc_cat_item_user_criteria_no_mtom` for access restrictions.

### Approval Not Triggering

**Cause:** The item has no flow or workflow with an approval step, or the step's condition does not match
**Solution:** Check `flow_designer_flow` / `workflow` on the item, then the flow's execution details for the request.

### Choices Not Displaying for Dropdown

**Cause:** `question_choice` records are not linked to the correct variable sys_id
**Solution:** Query `question_choice` with `question=[variable_sys_id]` and verify `inactive=false`.

## Examples

### Example 1: Generate Item from Description

**Input:** "Create a catalog item for requesting a parking pass. Employees should select their office location, parking type (indoor/outdoor), vehicle license plate, and start date. Manager approval required."

**Generated Item:**
- Name: "Parking Pass Request"
- Category: "Facilities"
- Variables: Office Location (reference), Parking Type (dropdown), License Plate (text), Start Date (date)
- Approval: Manager approval

### Example 2: Software License Request

**Input:** "Need a form to request software licenses. Users pick the software from a list, enter number of licenses, provide justification. Over 10 licenses needs IT Director approval."

```
Tool: SN-Create-Record
Parameters:
  table_name: sc_cat_item
  data:
    name: "Software License Request"
    short_description: "Request new or additional software licenses"
    category: [software_category_sys_id]
    sc_catalogs: [catalog_sys_id]
    active: true
    type: item
    group: [software_team_sys_id]
    order: 200
```

### Example 3: Bulk Item Generation

**Input:** "Create 3 items for the HR category: Badge Replacement ($25), Desk Relocation (free), and Ergonomic Assessment (free)"

Use one `SN-Batch-Create` call as in Step 4: give each item a `save_as` name and reference it from that item's variables.

## Related Skills

- `variable-management` - Advanced variable configuration and variable sets
- `ui-policies` - Dynamic form behavior based on variable values
- `approval-workflows` - Complex approval routing and escalation
- `item-creation` - Standard item creation procedures
- `request-fulfillment` - Fulfillment workflow configuration
- `multi-turn-ordering` - Conversational ordering via Virtual Agent
