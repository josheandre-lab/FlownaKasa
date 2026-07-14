use tauri::State;

use crate::{
    error::CommandError,
    models::{
        CompleteSaleInput, CompleteSaleResult, CreateProductInput, DashboardSummary, ProductDto,
        RecordStockMovementInput, SaleHistoryEntryDto, StockMovementResult,
        UpdateProductPriceInput,
    },
    service::PosService,
};

#[derive(Debug)]
pub struct AppState {
    service: PosService,
}

impl AppState {
    pub fn new(service: PosService) -> Self {
        Self { service }
    }
}

#[tauri::command]
pub fn get_dashboard_summary(state: State<'_, AppState>) -> Result<DashboardSummary, CommandError> {
    state
        .service
        .get_dashboard_summary()
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn list_products(state: State<'_, AppState>) -> Result<Vec<ProductDto>, CommandError> {
    state.service.list_products().map_err(CommandError::from)
}

#[tauri::command]
pub fn list_sales(state: State<'_, AppState>) -> Result<Vec<SaleHistoryEntryDto>, CommandError> {
    state.service.list_sales().map_err(CommandError::from)
}

#[tauri::command]
pub fn create_product(
    input: CreateProductInput,
    state: State<'_, AppState>,
) -> Result<ProductDto, CommandError> {
    state
        .service
        .create_product(input)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn update_product_price(
    input: UpdateProductPriceInput,
    state: State<'_, AppState>,
) -> Result<ProductDto, CommandError> {
    state
        .service
        .update_product_price(input)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn record_stock_movement(
    input: RecordStockMovementInput,
    state: State<'_, AppState>,
) -> Result<StockMovementResult, CommandError> {
    state
        .service
        .record_stock_movement(input)
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn complete_sale(
    input: CompleteSaleInput,
    state: State<'_, AppState>,
) -> Result<CompleteSaleResult, CommandError> {
    state
        .service
        .complete_sale(input)
        .map_err(CommandError::from)
}
