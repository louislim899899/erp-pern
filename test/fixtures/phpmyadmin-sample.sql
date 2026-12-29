-- Illustrative phpMyAdmin export. All names and amounts are synthetic.
SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
/*!40101 SET NAMES utf8mb4 */;
START TRANSACTION;
CREATE TABLE `e_company` (
  `id` int(11) NOT NULL,
  `name` varchar(255) DEFAULT NULL,
  `email` varchar(255) DEFAULT NULL,
  `tel` varchar(25) DEFAULT NULL
) ENGINE=InnoDB;
INSERT INTO `e_company` VALUES (7,'Test Electrical Supply; O\'Connor','supply@example.test','03-55550101');
INSERT INTO `e_project` (`id`, `company_id`, `project_no`, `name`, `value`, `status`, `start`, `is_deleted`) VALUES (15,7,'PL-LEGACY-015','Legacy Warehouse Upgrade',125000.50,'On Going','2024-08-15 00:00:00',0);
INSERT INTO `e_job` (`id`, `project_id`, `name`, `boq`, `quantity`, `uom`, `percent_complete`) VALUES
(100,15,'Main LV electrical board','1.0',1,'lot',100.0),
(101,15,'Install trunking','1.1',240.5,'m',30.0);
INSERT INTO `e_job_relation` (`id`, `job_id`, `parent_job_id`) VALUES (1,101,100);
INSERT INTO `e_purchase_order` (`id`, `purchase_order_no`, `po_date`, `project_id`, `company_id`, `total`, `type`) VALUES (29,'PO-LEGACY-29','2024-09-01',15,7,'2500.10','outgoing');
INSERT INTO `e_invoice` (`id`, `invoice_no`, `project_id`, `company_id`, `job_id`, `invoice_date`, `type`, `total`, `tax`, `purchase_order_id`, `remark`, `is_deleted`) VALUES
(57,'INV-LEGACY-57',15,7,101,'2024-09-10 00:00:00','incoming',2500.10,0,29,'Containment; Level 12\nChecked',0),
(58,'INV-ARCHIVED-58',15,7,NULL,'2024-09-11 00:00:00','incoming',550.00,0,NULL,'Archived sample',1);
INSERT INTO `e_invoice` (`id`, `invoice_no`, `project_id`, `company_id`, `invoice_date`, `type`, `total`, `status`, `is_deleted`) VALUES
(59,'INV-LEGACY-PAID-59',15,7,'2024-09-12','outgoing',340.60,'Paid',0),
(60,'INV-LEGACY-UNDATED-60',15,7,NULL,'outgoing',NULL,'Recorded',0);
INSERT INTO `e_item` (`id`, `name`, `description`, `item_no`, `uom`) VALUES (3,'Conduit','GI conduit, heavy duty','GI-25','m');
INSERT INTO `e_invoice_item_map` (`id`, `invoice_id`, `item_id`, `boq`, `quantity`, `unit_price`, `amount`) VALUES (3,57,3,'1.1',10,250.01,2500.10);
INSERT INTO `e_user` (`id`, `username`, `first_name`, `last_name`) VALUES (1,'legacy-test','Test','Reviewer');
INSERT INTO `e_invoice_approval` (`id`, `invoice_id`, `is_approved`, `approved_by`, `approved_date`) VALUES (8,57,1,1,'2024-09-12 11:31:00');
INSERT INTO `e_job_transaction_group` (`id`, `model_class`) VALUES (3,'Invoice');
INSERT INTO `e_job_transaction` (`id`, `job_id`, `group_no`, `transaction_group_id`, `model_id`) VALUES (9,101,2,3,57);
INSERT INTO `e_file` (`id`, `name`, `filename`) VALUES (5,'INV-LEGACY-57.pdf','legacy-invoice.pdf');
INSERT INTO `e_file_map` (`id`, `file_id`, `model_id`, `model_class`, `model_attribute`) VALUES (8,5,57,'app\\models\\Invoice','supplier_invoice');
INSERT INTO `e_item_inventory_history` (`id`, `item_id`, `quantity`, `type`, `created_at`) VALUES (4,3,16,'in','2024-09-13');
INSERT INTO `e_item_inventory` (`id`, `item_id`, `stock`) VALUES (6,3,21);
COMMIT;
